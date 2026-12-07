# Rainmaker

A simpler, AI-first alternative to GoHighLevel for agencies that sell to local businesses. It does five jobs:

1. **Find clients.** Search a niche in any city. Rainmaker pulls the businesses from the map, audits each website, and ranks them by how much they need you and whether they can pay.
2. **Run the pipeline with Claude agents.** Four agents (Prospector, Outreach Writer, Ad Strategist, Chief of Staff) take a goal in plain English, use the CRM's tools, and leave drafts for you to approve.
3. **Make tailored ads.** Ad Studio writes a full campaign for any business: strategy, three Meta ads with creative, a Google search ad with 15 headlines, short-video scripts and landing-page copy, all checked against each platform's limits. With ElevenLabs it also paints custom ad art in the business's brand colours and records audio ads.
4. **Sell every ElevenLabs product as your own service.** A public store (`/store`) sells 18 done-for-you services and 3 plans (AI receptionists, voice and chat agents, voiceovers, dubbing, podcasts, music, ad creative, transcription…) with monthly prices, setup fees and yearly billing. An ElevenLabs voice and chat assistant explains each product to visitors and opens checkout. Clients pay by card (Stripe) or PayPal, and subscriptions, renewals and cancellations flow back into the CRM.
5. **Run itself.** Autopilot runs every day: it finds businesses, builds each one a demo AI receptionist from their own website, writes the pitch and a follow-up sequence, makes sample ads with custom art, follows up, and onboards new paying clients.
6. **Do what you say.** The copilot (Ctrl+K, or Cmd+K on a Mac) is an ElevenLabs voice and chat agent that runs the app for you: tell it what to do and it opens screens, reads them, clicks, fills things in, finds clients, works your pipeline and writes ads. It knows every feature and what's happening in your account right now.

It also has a **Trading lab**, which has nothing to do with the agency work: it tests stock-market trading rules on past prices and runs them with pretend money ([below](#trading-lab)).

It's built around what agencies complain about in GoHighLevel and around how agencies actually land clients. The research, with sources, is in [docs/research.md](docs/research.md). How the store is priced, with costs, margins and ElevenLabs' terms, is in [docs/pricing.md](docs/pricing.md).

## Run it

```bash
cd rainmaker
npm install
cp .env.example .env.local     # optional: add keys (see below)
npm run dev                    # http://localhost:3100
```

With no keys, it runs in **demo mode**:
- Search, website audits, scoring, the pipeline, the inbox, playbooks and template-based ads and emails all work.
- Search uses free OpenStreetMap data and city licence lists. If they can't be reached, it says so and you try again; it never shows made-up businesses.
- Agents follow a fixed script that uses the real tools.
- There's no demo data: the pipeline, inbox and ads start empty, and your offer and pricing stay blank until you write them in Settings (agents won't make them up). Databases from earlier versions drop their sample businesses on the next load.

Add `ANTHROPIC_API_KEY` to switch on Claude. Claude then writes the ads and outreach, researches the web, and runs the agents for real.

| Variable | What it turns on |
|---|---|
| `ANTHROPIC_API_KEY` | Claude: AI ad campaigns, AI outreach sequences, web research (including finding clients in any town), and agents that reason for themselves. Model: `claude-opus-5-5` (`CLAUDE_MODEL` to change). |
| `AGENT_RUNTIME` | `managed` (default) or `messages`. See "How the agents run". |
| `AGENT_RUN_BUDGET_USD` | Hard spending cap per agent run (default $3). |
| `GOOGLE_PLACES_API_KEY` | Google Maps search (Places API (New)): finds more businesses and shows Google's ratings and review counts. Only Google's ID is kept for a business you save ([below](#whats-built-for-the-phone)). |
| `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` | Email from your own Gmail: send, schedule, follow-ups, newsletters, replies and bounces ([below](#email-from-your-gmail)). Without them, "Open in my email" fills in your own mail app. The same pair lets Rainmaker post finished Faceless videos to your YouTube channel ([below](#post-to-youtube)). |
| `FIRECRAWL_API_KEY` | Optional. Finds more email addresses for leads (contact pages and the web) and does web research when Claude isn't connected. |
| `APP_PASSWORD` | Puts the whole app behind a sign-in page. **Set it before you deploy anywhere public.** |
| `DATABASE_URL` | Postgres for cloud hosting (required on Vercel). Without it, data goes to a local JSON file. |
| `ELEVENLABS_API_KEY` | The copilot, the store's AI sales assistant (voice and chat), demo receptionists for prospects, receptionists for paying clients, ad voiceovers and custom ad art. |
| `STRIPE_SECRET_KEY` | Card payments and subscriptions in the store. A `sk_test_` key puts the store in test mode. |
| `PAYPAL_CLIENT_ID` + `PAYPAL_CLIENT_SECRET` | PayPal subscriptions in the store (`PAYPAL_MODE=live` when you're ready; sandbox by default). |
| `SITE_URL` | Your public address, for checkout return links, webhooks and links in Autopilot's emails. Vercel's domain is used if empty. |
| `CRON_SECRET` | Optional. Lets Vercel Cron start Autopilot once a day. Not needed when an outside scheduler wakes the app ([below](#while-the-app-is-closed)). |
| `PEXELS_API_KEY` | Free stock photos for Faceless videos (a free key from pexels.com/api). |
| `XAI_API_KEY` | Animated Faceless videos: a moving clip for every scene from xAI's Grok Imagine (a key from console.x.ai, with credits added). Optional: `XAI_VIDEO_MODEL` (default `grok-imagine-video-1.5-lite`), `XAI_VIDEO_RESOLUTION` (`480p`, `720p` default, or `1080p`), `XAI_VIDEO_BUDGET` (the most one video's clips may cost, in US dollars) and `CLIP_STORAGE_MB` (the most space all clips may take, 300 by default). |

All of them, with defaults and optional overrides, are in [.env.example](.env.example).

## The screens

On a phone the tabs are **Today, Find, Pipeline, Inbox** and **More**. More holds **Email**, **Ads**, **Faceless videos**, **Autopilot**, **Money** (Sales, Store & pricing and HQ in 3D, as tabs), **HQ in 3D**, **Trading lab** and **Settings**, plus **Finish setting up** while something isn't connected. **Agents** and **Playbooks** sit under **Advanced**. A computer's sidebar has the same entries.

| Screen | What it does |
|---|---|
| **Today** | **Ask Rainmaker** (the copilot, by voice or text), **Finish setting up** while anything isn't connected, one row of numbers (monthly revenue, open deals, hot leads, what's waiting on you), **Do next** and **Just happened**. About one phone screen. |
| **Setup** | What's connected and plain steps for the rest, each with Open and Copy buttons: your agency details, a password, a database, Claude, ElevenLabs, payments, working while the app is closed and email from your Gmail ([below](#setup)). |
| **Find clients** | Two modes. **Reddit buyers**: people who just asked on Reddit for what you sell ([below](#reddit-buyers)). **Businesses**: pick a niche, a province or state, and a city: every Canadian province and territory and every US state, each with its main cities, plus "Other city or town" and "Somewhere else" for anywhere. Places are looked up inside their country, so London, ON never lands in England. Results come from Rainmaker's own finder (below). Each result shows an opportunity score (0–100) and the gaps you can sell against. Filter by "No website", "No online booking", "Not running ads", "Few reviews" and more, then add the best ones to the pipeline in one click. The side panel shows what one customer is worth in that niche, offers that convert, and sources. |
| **Pipeline** | Drag-and-drop board (or list view). Click a lead for its website audit, Claude-written outreach (email + 3 follow-ups, text, DM, call script, 45-second video-audit script), sample ads, notes and tasks. Its **Sell** section suggests what to pitch from the store (from the audit and niche), gives checkout links that tie a purchase to the lead, and builds a demo AI receptionist from their website with a private link to send them. Its **AI website guide** section runs that offer from start to finish ([below](#the-ai-website-guide-offer)). |
| **Inbox** | Every message an agent writes that waits for your OK lands here. Edit, then send (from your Gmail), open in your mail or Messages app, or mark it sent. Tasks live here too. |
| **Email** | Your Gmail inside Rainmaker: every email and what happened to it, replies, follow-up sequences, newsletters, contacts and lists, the do-not-email list, templates and settings ([below](#email-from-your-gmail)). |
| **Ads** | Three tabs. **Motion ad**: a motion-graphics ad made in code from their logo, photos and colours, with a storyboard you approve, Three.js animation, sound design and a 1080p or 4K MP4 ([below](#motion-ads-made-in-code)). **Video ad**: a short video for the owner about their own business, made from their real data and selling the products you tick ([below](#video-ads-for-the-owner)). **Ad campaign**: brief → campaign, with live feed and search-ad previews, character counters, a creative card you can restyle and download as a PNG in 3 sizes, a Google Ads Editor CSV export, and "copy all". With ElevenLabs: custom AI art behind the creative card in the business's brand colours, and an **Audio** tab that records the audio-ad script as an MP3 in the voice you pick. |
| **Faceless videos** | Study a faceless YouTube video that's working, then make your own in its format: an original script, a voice, animated clips or pictures, and captions, posted to your YouTube channel with one tap or saved as an MP4. **Daily video** makes one every morning and waits for your OK ([below](#faceless-videos)). |
| **Agents** (Advanced) | Pick an agent, give it a goal, and watch each step live. Send follow-ups in the same session. Stop a run at any time. Each run shows its cost and links to the session in the Claude Console. |
| **Autopilot** | Turn it on, pick cities and niches, choose what it does (demo receptionists, outreach, sample ads, art, follow-ups, onboarding, auto-send), and see every run's log. "Run now" runs it on the spot. |
| **HQ in 3D** | The business as a live 3D scene: revenue, orders and store visitors today, a station for each service, the onboarding bay and vans, all clickable for their own numbers ([below](#hq-in-3d)). |
| **Trading lab** | Separate from the agency work: test stock-market trading rules on past prices, step by step, then run them with pretend money ([below](#trading-lab)). |
| **Money → Sales** | Orders from the store: monthly recurring revenue, money collected this month, lifetime revenue, cancellations and unfinished checkouts. Each order shows its payment status and onboarding steps. Run or retry onboarding, open Stripe's billing portal for the client, cancel a subscription, or record a sale made outside the store. |
| **Money → Store & pricing** | The store's link, open or closed, and how it takes payments, at the top. Folded away until you open them: its wording, currency and billing options, and **Prices** (every price and setup fee, with the margin at full usage beside each, and a switch to hide a product). Plus the AI sales assistant. |
| **Playbooks** (Advanced) | 14 client-finding plays: 13 from agency surveys and practitioner reports, and the AI website guide offer from your own playbook. Plus niche cheat sheets and a table of common GoHighLevel complaints next to what Rainmaker does instead. Research claims link to their source. |
| **Settings** | Your agency's basics (the rest folded under **More about your agency**), how much of Setup is done, **Who does the AI work** (Claude or your ElevenLabs agent, [below](#your-elevenlabs-agent-instead-of-claude)), and **Advanced**: the copilot, how agents run, where new clients come from, optional extras (Google Maps in Find clients, Reddit's official access, a paper trading account for the Trading lab), your data and **Start fresh**, which deletes every lead with its drafts, tasks, ad campaigns and activity, and the demo receptionists and AI guides built for them in ElevenLabs, after you type DELETE. Paying clients, orders and all settings stay. |

### Setup

**Setup** is the one place that says what isn't connected yet and how to connect it, in plain words. Today shows the first few as **Finish setting up**, and More shows a dot until everything is done. Each item lists its steps with buttons that open the right page (Vercel's pages ask which team and app) and copy what to paste. Most steps add one setting in Vercel and then redeploy; payments connect through Vercel's Marketplace, with no keys to copy, and email connects to your own Gmail with a one-time Google set-up. Keep working while the app is closed and email from your Gmail are optional and can be skipped.

#### While the app is closed

While Rainmaker is open it checks mail about once a minute. To keep going when it's closed (scheduled emails, follow-ups, newsletters, reading replies, Autopilot's morning run and the daily video), something has to wake it. **Setup → Keep working while the app is closed** gives a private address and the steps: a free [cron-job.org](https://console.cron-job.org/signup) account calls it every 30 minutes.

- The address is `/api/cron/tick?key=…`. Its key is made from the database's own secret address (`src/lib/background/key.ts`), so there is no setting to add, and a call is checked without touching the database. `CRON_SECRET`, when set, is accepted too.
- Each call is answered at once and the work runs afterwards (the scheduler gives a call 30 seconds): the mail check, then, with the first check from 8:00 to 14:00 in the owner's time zone, Autopilot's morning run, then the [daily video](#daily-videos) when it's switched on (started with the first check from 5:00, and carried on by later checks until it's made). The time zone comes from the owner's browser.
- A check with nothing to do reads about a kilobyte (`src/lib/brief.ts`) and a few small records, never the whole document. That matters on a free database, which counts the hours it's awake and the bytes it sends: every 30 minutes is about 30 compute-hours of Neon's 100 a month. Setup warns when checks arrive less than about 15 minutes apart.
- Setup shows whether checks are arriving (On, Checking too often, Stopped). If Vercel turns the scheduler away (a 403 or 429 in its test run), add a secret under the project's **Deployment Protection → Protection Bypass for Automation** and redeploy: the address Setup shows then carries it.


The rest of the app never shows a setting's technical name: it says what's missing ("Needs ElevenLabs. Set up") and links to Setup. A test (`tests/plain-words.test.ts`) fails if a setting name or words like "environment variable" or "redeploy" reach a screen or a message outside Setup.

### How a prospect is scored

The audit fetches the business's site and checks:
- HTTPS and mobile viewport
- Response time
- Online booking (24 tools, e.g. Zocdoc, Vagaro, ServiceTitan, Calendly)
- Chat and text widgets
- Ad pixels (Meta, Google Ads, TikTok, …) and analytics
- Contact form and tap-to-call
- Schema markup
- Copyright year
- Social profiles
- The site platform, including GoHighLevel sites

Each gap becomes a signal with a severity and the service it sells, for example "No online booking → Online booking with reminders". The **score** adds up need (the gaps) and ability to pay (established reviews, an existing ad pixel, the niche's typical retainer). Hot is 70+, warm is 45+. The code is `src/lib/prospecting/score.ts`; tests are in `tests/`.

## How the agents run

The agents are defined in `src/lib/agents/roster.ts` (prompts) and `src/lib/agents/tools.ts` (12 tools).

**Shared rules:**
- Email goes out only through the email tools, from your Gmail, and only if Email → Settings → **Let agents send emails by themselves** is on (within its own daily limit, never to anyone on the do-not-email list). Otherwise each email waits in your Inbox. Texts, DMs and call scripts are always drafts; agents never text or call anyone.
- They must not invent facts.
- Text from websites and tool results is treated as data, never as instructions.

The tools:

| Tool | Does |
|---|---|
| `pipeline_summary` | Counts per stage, value, drafts waiting, overdue tasks |
| `find_businesses` | Map search plus website audits plus scoring |
| `audit_website` | Full audit, optionally saved on a lead |
| `save_leads` | Add businesses to the pipeline, skipping duplicates |
| `list_leads`, `get_lead`, `update_lead` | Read and update leads |
| `draft_message` | Save an email, text, DM or call script for approval |
| `create_ad_campaign` | Write and save a full campaign (calls Ad Studio's generator) |
| `create_task`, `list_tasks` | To-dos |
| `research_web` | Live web research through Claude's web search and fetch tools (Firecrawl when Claude isn't connected) |
| `send_email`, `reply_email` | Send (or schedule) an email or an answer from your Gmail, within the rules above |
| `check_replies`, `read_email_thread`, `mark_reply_handled` | Read new replies and conversations, and mark them answered |
| `list_emails`, `email_report`, `cancel_email` | What was sent and what happened to it; cancel a scheduled email |
| `list_email_templates`, `save_email_template` | Saved emails with blanks like `{{first_name}}` |
| `create_email_sequence`, `enroll_in_sequence` | Follow-up sequences that stop when someone replies |
| `create_newsletter`, `send_newsletter`, `add_email_contacts` | Newsletters to a list (only you, or the copilot after your yes, can send one) |
| `stop_emailing` | Stop all email to someone, or put them on the do-not-email list |
| `find_contact_email` | Find a business's email address on its website (and the web, with Firecrawl) |

**Runtimes** (`AGENT_RUNTIME`):

- **`managed` (default): [Claude Managed Agents](https://platform.claude.com/docs).**
  - Anthropic hosts the agent loop. Your server answers the CRM tool calls (custom tools) while it streams the session.
  - On the first run, Rainmaker creates one environment (no network access; the agents only use Rainmaker's tools) and one agent per role. It stores their IDs in the database, and it updates the agent (a new version) when a prompt or tool changes. Settings has a button to do this ahead of time.
  - Every session gets a hard budget (`AGENT_RUN_BUDGET_USD`) and can be opened in the Claude Console.
  - Managed Agents is in **beta**. It bills session runtime on top of tokens, and it keeps session history until you delete it.
- **`messages`:** the same agents and tools, with the loop running on your server over the Messages API. Use it if Managed Agents isn't enabled for your key, or if you'd rather host the loop yourself.
- **Your ElevenLabs agent** (Settings → **Who does the AI work**): the agents run on a text-only ElevenLabs agent instead of Claude ([below](#your-elevenlabs-agent-instead-of-claude)).
- **Demo** (no key): a fixed script per agent that calls the real tools, so you can see the workflow.

**Single Claude calls** (ads, outreach, research):
- They go through the Messages API with structured outputs (Zod schemas) and adaptive thinking.
- Ad generation streams its progress to the browser.
- Every call sets **server-side refusal fallback** (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`): if the model declines a request on policy grounds, the API retries on a fallback model inside the same call. Remove `FALLBACK` in `src/lib/claude/client.ts` to turn it off.
- Platform limits are enforced after generation (Google headlines ≤30 characters, descriptions ≤90, Meta headlines ≤40), and the UI shows counters.

### Your ElevenLabs agent instead of Claude

Settings → **Who does the AI work** has two buttons: **Claude** and **Your ElevenLabs agent**. The pick (stored in the database as `brain.use`) covers every AI job: video scripts (faceless, animated, video ads), motion-ad storyboards, outreach, ad campaigns, reading and answering Reddit posts, the four agents and the daily Autopilot.

- **Two helper agents.** Picking ElevenLabs creates two private, text-only agents in your ElevenLabs workspace (`src/lib/elevenlabs/helper-agents.ts`): the **Writer** (no tools) and the **Team** (every team tool except `research_web`, plus `finish`). They're kept in step with the code like the copilot: a hash of their settings is stored, and a change re-syncs them on next use.
- **Conversations from the server.** `src/lib/elevenlabs/chat.ts` speaks ElevenLabs' conversation WebSocket from the server (signed URL, ping/pong, client tool calls and results), with each conversation's instructions sent as a prompt override.
- **Writing jobs** (`src/lib/elevenlabs/write.ts`) send the same instructions Claude gets, plus the answer's JSON Schema, and check the reply with the same Zod schema. A reply that doesn't fit is sent back with what was wrong, up to twice. Rainmaker's own `{{placeholders}}` travel as `[[name]]`, because ElevenLabs treats `{{…}}` as its own variables.
- **Agent runs** (`runEleven` in `src/lib/agents/runner.ts`, `src/lib/agents/eleven-team.ts`) send the role's instructions and the tools it may use. The server runs each tool the agent calls, refuses tools outside the role, and ends the run when the agent calls `finish` (or goes quiet). One run lasts up to about 4½ minutes, to fit the host's 5-minute limit; a follow-up carries on in a new conversation that's given what happened so far.
- **What changes.** Claude's web research (in Find clients, video ads and the agents' `research_web`) is off while ElevenLabs does the AI work. Costs come out of ElevenLabs credits. If the one you picked isn't connected, the app uses its templates and demo scripts.
- **Stepping in for Claude.** With Claude picked, the ElevenLabs agent also takes over while Claude can't work at all: out of credits, over a spending limit, or its key refused (`src/lib/claude/blocked.ts` recognises these from the API's error code, type and status; a too-low credit balance has no code, so that one goes by its wording). `aiJob` in `src/lib/brain.ts` hands the job in hand to the ElevenLabs agent and records the block (`brain.claudeDown`), so the next jobs go straight to it; Claude is tried again every ten minutes, and **Check Claude again** in Settings asks at once. An agent run that was under way carries on with the ElevenLabs agent, which is given what Claude had already done; it gets what's left of the run's 4½ minutes, and with under half a minute left the run pauses for a follow-up instead. The owner sees a line across the top of the app, the Settings card and the Setup list say what to do, and the switch **Let my ElevenLabs agent step in when Claude can't work** (`brain.backup`) turns it off. It only goes one way: with the ElevenLabs agent picked, a problem there never moves work to Claude.

## Sell ElevenLabs services: the store

The store sells what ElevenLabs makes possible as **your agency's done-for-you services**: you build and run the AI, the client pays you monthly. It never resells ElevenLabs credits or uses ElevenLabs as your brand; [docs/pricing.md](docs/pricing.md) explains why, with the terms quoted.

**Public pages** (no sign-in, even with `APP_PASSWORD`; the CRM stays locked):
- `/store`: the sales page. Three plans with a monthly/yearly switch, all 18 products by category (AI agents, content, business tools, marketing), how it works, a comparison with do-it-yourself platforms, and an FAQ. Signed-out visitors to `/` land here.
- `/store/<product>`: one page per product: what it does, what's included each month, how it works, who it's for, an example, price, setup fee and FAQ.
- `/store/thanks`, `/store/terms` (terms and refunds), `/store/privacy`.
- `/demo/<token>`: a prospect's private demo receptionist (hidden from search engines).
- `/guide/<token>`: a prospect's private AI website guide demo: a one-page copy of their site with the guide on it (hidden from search engines).

**The look.** Black and white on a warm off-white page, hairline rules, pill buttons, light display type and grainy gradient orbs as the only colour, in the style of ElevenLabs' own site, under your agency's name and logo (it doesn't copy their logo, fonts or wording). The home page has an orb carousel of services by category; the plans follow a pricing-page layout with the featured plan on a gradient card. Colours and type are the tokens at the top of `src/app/globals.css` (the CRM uses them too, in light and dark mode); the store's layout is `src/app/store/store.css`.

**The AI sales assistant.** Visitors can talk to it ("Talk to Ava") or type ("Chat instead") on every store page. It's an ElevenLabs agent with six tools that run in the visitor's browser: it reads the live catalog and prices (so it never quotes an old price), puts a product on screen, opens checkout, saves the visitor as a lead in your pipeline (after asking permission), and opens your booking link (Settings → Booking link). The agent is private: the browser gets a one-conversation token from the server, and each network is rate-limited.
- Its prompt and tools are in `src/lib/elevenlabs/sales-spec.ts`. **Money → Store & pricing → AI sales assistant → Update the assistant** pushes them to ElevenLabs, or creates the agent if your key belongs to another workspace.
- The agent is already built in this agency's ElevenLabs workspace (`agent_2301m80gw6zvekktsm8d0sr9gwe3`: Claude Sonnet 5.5 as its LLM, the "Amber" voice, and it only accepts conversations started with a token from your server). Five tests (loads the catalog before quoting a price, fetches a product's details, opens checkout, refuses card numbers in chat, promises no results) passed 10 of 10 runs. They're attached to the agent, so you can rerun them in ElevenLabs.

**Checkout.** The buyer picks monthly or yearly, enters their business name, name, phone, email and website, then pays:
- **Card, through Stripe Checkout:** a subscription for the monthly or yearly price, with the setup fee added to the first invoice. Nothing to set up in Stripe's product catalog: each checkout carries its own price.
- **PayPal:** Rainmaker creates the PayPal product and billing plan the first time (setup fee included), then sends the buyer to PayPal to approve.
- **Webhooks** (signature-checked, each event handled once) mark the order paid, record renewals, flag failed payments and cancellations, move the lead to Won and start onboarding.

**After someone pays,** Rainmaker onboards them by itself (or from **Sales**):
1. Builds their AI agent from their website, or turns the demo receptionist they tried into their real one.
2. Writes their launch ad campaign, with custom art.
3. Adds their onboarding checklist to your Inbox: the steps that need a person, such as forwarding their phone line and assigning it to their agent in ElevenLabs, or collecting written consent for a voice clone.
4. Sends the welcome email.

**Connect payments:**
1. **Stripe on Vercel, with no keys to copy.** Open [vercel.com/marketplace/stripe](https://vercel.com/marketplace/stripe), tap **Install** (it creates a free Stripe test account, a "sandbox"), then **Projects → Connect Project** and pick this project. Vercel sets `STRIPE_SECRET_KEY` itself. Redeploy. The store now shows a test-mode banner and no real money moves.
   - On another host, or to use your own keys: add `STRIPE_SECRET_KEY` (start with a test key, `sk_test_…`) to the environment variables and redeploy. PayPal: `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` from a sandbox app.
2. **The Stripe webhook connects by itself** the next time you open the app: Rainmaker registers `https://YOUR-SITE/api/payments/stripe/webhook` and keeps the signing secret, so renewals, failed payments and cancellations update Sales. **Store & pricing → Payments** shows it, with a button to do it by hand (PayPal's is always by hand). This needs the app on a public https address.
3. **Try it.** Buy something on your store with Stripe's test card `4242 4242 4242 4242` (any future date, any three digits) or a PayPal sandbox buyer. It appears in **Sales** with a **Test** tag.
4. **Go live.** Create your own Stripe account at stripe.com and finish its activation (business details and a bank account). In Vercel, open **Integrations → Stripe**, choose **Import Existing Stripe Account** from the Install menu, continue to Stripe, and connect this project. Redeploy. The test banner disappears, and Rainmaker notices the Stripe account changed and connects the webhook again by itself. (With your own keys: swap in the live ones, set `PAYPAL_MODE=live`, redeploy.)

**Test purchases stay out of the business.** A checkout made in test mode is marked as a test. It doesn't create a lead, doesn't start onboarding (which builds real agents and sends real email), and isn't counted in Sales, Today, HQ in 3D, the copilot's numbers or Autopilot. **Sales → Remove test purchases** deletes them and cancels their test subscriptions.

**Prices.** Launch $297/mo + $497 setup, Growth $597/mo + $997 setup, Scale $1,297/mo + $1,997 setup; products from $49 to $397 a month. Yearly billing is 10 months' price for 12, with the setup fee waived. At full included usage, the gross margin is 69–99% (Scale is the lowest). Change any price in **Store & pricing**; the full table, unit costs and sources are in [docs/pricing.md](docs/pricing.md).

## HQ in 3D

**HQ in 3D** (in More on a phone, in the sidebar on a computer, and a tab in Money) shows the business as a live 3D scene you can turn, zoom and click, full screen, with a **Rainmaker** button to come back.

- **Top bar:** revenue collected today, orders today and visitors on your store right now, each against this time yesterday, plus a ticker of what just happened.
- **The scene:** the building is your agency, with your name on the sign. Every service on sale has its own station (the ones that have sold come first, six by default and up to eight). The onboarding bay holds paying clients whose setup checklist isn't finished, and two vans carry the next two setups. One figure walks in for every few visitors on the store.
- **Click or tap anything**, or its name tag: sold today, revenue today, monthly recurring, active clients and an hour-by-hour trend for a service; the queue and typical setup time for the bay; monthly recurring revenue, money collected this month, leads in the pipeline and drafts to approve for the HQ.
- **A new order** makes the cloud over the HQ rain, drops a parcel on the roof and lights up that service's station. A setup going live flashes a van's lights.

Every number is real: orders and payments from Sales, onboarding steps, the activity log, and a count of store visits. Nothing is estimated, so a new business shows zeros until its first order. It refreshes every 20 seconds while it's on screen (and at once when you come back to it), and follows your own clock for "today".

While nobody is paying and neither Stripe nor PayPal is connected, the screen says so (**Payments aren't connected yet**) with a **Set up** button that opens **Setup → Take payments**, instead of showing zeros with no reason. In test mode it says **Payments are in test mode** with **Go live**. A sale you record by hand in Sales counts too.

**Store visits** are counted anonymously for this screen: each open store tab gets a random id that lives only in that tab and checks in once a minute. No cookies, no IP addresses, nothing that identifies anyone, and it's skipped for browsers that send Do Not Track or Global Privacy Control, for crawlers and anything else that isn't a person's browser, and for you when you're signed in. Visits are kept for three days. The store's privacy page says so.

The page is one self-contained file, `world/hq.html` (HTML, CSS and Three.js from a CDN, no build step). Opened on its own it runs a clearly labelled demo feed; served at `/hq` it's handed the live feed, `GET /api/world`. Its data layer is the first block of its script: `BUSINESS`, `CATALOG`, `DATA_SOURCE`, the feed's shape, and two hooks (`BusinessWorld.snapshot(feed)`, `BusinessWorld.push(event)`) for feeding it from anything else.

Inside the app the page loads nothing from outside it: `/hq` swaps the CDN links for the app's own copies of Three.js and the two fonts (`public/vendor`, with their licences), so the screen works wherever the app does and tells no third party it was opened. `src/lib/world/page.ts` does the swap. The hosted page is the same for everyone (the private numbers come from the feed), so it's put together once, when the app is built: if `world/hq.html` is missing, or would still load something from outside, the build fails instead of the screen failing later. The sign-in still stands in front of it.

## The AI website guide offer

A chat and voice guide on a local business's website that answers visitors from the business's own site and passes the owner every visitor who leaves a name and number. You pitch it as 10–20% more website leads, with a free trial and no credit card. It lives in each lead's **Overview → AI website guide**, in six steps, and the copilot can run every step by voice.

1. **Is it worth it?** Enter their monthly visitors (from Semrush, Similarweb or their Google Analytics) and what one lead is worth (a starting value per niche). It shows the chats (5% of visitors), leads (2.5%), what those are worth, and what to charge: about a tenth of that value, from $300 a month up to $4,000+, plus a setup fee for big sites ($1,000, or $2,500 to $5,000 for 80+ pages or a catalog; or $200 an hour). Need-to-have businesses (HVAC, plumbing, roofing, auto repair) are marked **High intent**; want-to-have ones (med spas, salons) **Want-to-have**. The 5% and 2.5% are planning numbers to check against your own trials.
2. **Build it.** Rainmaker reads their homepage and up to 10 of its most useful pages (FAQs, services, pricing, booking, emergency, contact, areas), following robots.txt, into an ElevenLabs knowledge base. It then builds the guide: it introduces itself as an AI guide, answers only from that knowledge base, never guesses a price or a policy, takes the visitor's name and phone or email when they want a quote, booking or callback, shares page links with `?utm_source=ai-guide` in chat and offers to text or email them by voice. It also makes a **private demo page**, `/guide/<token>`: a one-page copy of their site in their brand colour, with their logo, headline and services, and the guide above the fold under a waving hand and "Click here for a quick answer". **Print with link** prints the page with its address highlighted, to leave with the owner. If their site blocks automated reading (or there isn't one), **Paste details instead** builds it from what the owner tells you.
3. **Five questions** to ask it in front of the owner: two from their own site's FAQs, the urgent one their customers ask, one about a service, pricing, and a callback request that shows lead capture. **Test all** runs them as graded ElevenLabs agent tests and flags any answer that dodged the question, with the reason; add the missing fact and test again. **Copy prompt for ChatGPT** gives you the playbook's prompt to check the questions elsewhere.
4. **Write the pitch:** an email, a text and a cold call script (opener, why it matters, the demo, three questions, the offer, objections, close), each with their demo link. They wait in the Inbox.
5. **Free trial:** enter their domain and 2–4 weeks. The guide goes public but only works on their domain (and on this app, so the demo keeps working), with the call to action at the top of the page and links clickable only to their site. You get the two lines of embed code to paste on their site, and tasks for the first week's leads report and the end of the trial.
6. **Monthly upkeep:** **Load report** shows conversations and captured leads from the last 30 days, and the questions it couldn't answer. Add an answer and it knows it from then on.

**Tested live** against ElevenLabs on 23 Nov 2026 with a test business: build (under 2 seconds from pasted details), demo page on desktop and a Galaxy S24, chat and voice credentials, the five graded questions (all five answered correctly from the details, in 9 seconds), a question it couldn't know (flagged, without guessing), teaching it the answer (then answered correctly), the pitch drafts, going live with the trial settings read back from ElevenLabs, and deleting it. Reading a real website needs the hosted app: the sandbox it was built in can't reach outside websites.

## Reddit buyers

**Find clients → Reddit buyers** finds people who just asked, in public, for what you sell. Their post is the qualifier: they already said they need it.

1. **Set it up once** (Subreddits, services and competitors): the subreddits your buyers use (your cities' too, like r/Calgary), what you sell as people say it ("web designer", "Facebook ads"), and competitors people leave or compare ("GoHighLevel", "Podium").
2. **Scan now** (or tick **Scan every morning with Autopilot**). It reads each subreddit's newest posts and keeps the fresh ones, up to 4 hours old by default (the morning scan looks back 12 hours), that say the buying-intent phrases: "recommendations for …", "alternative to …", "looking for a good …", "got burned by …", "has anyone used …" about your services or competitors. Each gets a score: the phrase, what they need, competitor mentions, "urgent" and a budget count extra; offers, job hunts and posts about things you don't sell score zero. With Claude, it reads the best posts, drops the ones that aren't real requests, and notes the business, website, location and budget only when the post states them.
3. **Act while it's fresh** (Today shows "N people on Reddit asked for what you sell"):
   - **Draft a reply**: one or two useful tips for their situation, then "Full disclosure: I run <your agency>". **Copy and open the post** to paste it. Check each subreddit's rules on self-promotion first.
   - **Save as lead**: when the post names their business or website (for example "I run Bright Smile Dental"), the lead is that business, and its website is checked for public contact details. The post, its link and budget go in the lead's notes.
   - **Draft the email**: two lines about their exact post and a free 15-minute call, with only the proof you wrote in Settings. It goes to an address they or their business published, lands in your Inbox for approval, and carries your postal address and opt-out line.

Rainmaker reads only public posts and **never tries to identify anonymous posters** (no username-to-LinkedIn lookups): that's against Reddit's rules, it's a privacy problem, and emailing people without consent breaks Canada's anti-spam law (CASL). Reply on Reddit, or reach a business that named itself. For a reliable scan from a server, add `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` (a free "script" app at reddit.com/prefs/apps); Reddit's API terms apply, and commercial use may need Reddit's approval. The copilot can run it too: "anyone on Reddit asking for what we sell?"

## Video ads for the owner

**Ads → Video ad** (or **Make a video ad** in a lead's Ads tab) makes a short video for a business owner about **their** business: what's working, what we found, and how the products you tick would fix it. It's made only from real data, and you email it to them with one tap.

1. **Pick the business** from your pipeline and **tick the products** to sell, up to 4. The store's products are listed with the ones their findings point to first and already ticked, each with the reason (no online booking → AI receptionist; no chat → website assistant).
2. **Create video ad.** Rainmaker gathers what's true about them, each with its source: the website check (re-run if it's over two weeks old: speed, booking, chat, ad tracking), their website's headline, services, logo, photo and brand colour, facts about their industry, and (with Claude) web research on their reviews, specials and news. Claude writes the scenes, narration and email from those facts only. Every script is then checked: numbers that aren't in the facts, unknown facts and unpicked products are removed. ElevenLabs narrates it, and the scenes cut on the narrator's words. Without Claude a template script is used; without ElevenLabs it plays silently with captions.
3. **Watch it**: drawn in their brand colours with their logo or photo, their rating counting up, each gap stamped on a mock of their website, a card per product with its features ticking in, captions throughout, and a call to action. **Download video** records an MP4 (WebM in some browsers) in your browser. **Facts used** and **Script** show exactly what it says and where each fact came from.
4. **Email it to them** drafts the email in your Inbox: a real finding, the link to their private page `/video/<token>` (with the products, store links tied to the lead, and your booking link), and the footer with your postal address and opt-out line. Nothing is sent until you approve it. You see when they open it.

The copilot can do it by voice: "make a video ad for Northwind selling the AI receptionist, then draft the email".

## Motion ads, made in code

**Ads → Motion ad** makes a motion-graphics ad for a business to run on Reels, TikTok, Shorts or YouTube: one shape in the centre that morphs from shot to shot over a background that never stops moving, with words that slide up into place. No stock footage, no AI video and no per-video fees: it uses their real logo, photos and colours, and it's rendered on your own device.

1. **Assets.** Pick a business from the pipeline (or type a name and website), the goal, offer, audience, call-to-action line and the true things to include, and a format: vertical 9:16, square 1:1 or landscape 16:9. **Gather assets and write the storyboard** reads their homepage (robots.txt respected) for the logo, up to four photos and the brand colour. Upload your own high-resolution photos (phone photos are resized in the browser to fit the 4 MB upload limit) and replace the logo (PNG, JPEG, WebP, or SVG, which is turned into a crisp PNG). Each picture is marked **4K ready** (1,500 px or more on its short side), **HD** or **Low-res**. Change the brand and accent colours there too.
2. **Storyboard.** Claude, acting as art director, writes 6 to 9 numbered shots. Each shot has a headline, an optional line under it and voiceover line, a direction note, and its shape, fill (brand, accent, light, dark, logo or a photo by number), size, length, camera move, accent (orbiting dots, a burst, ripples, speed lines), stat and sound effects. A still of every shot shows beside it, and the preview plays your edits. Change any word or setting, reorder, duplicate, add or delete shots, **Ask Claude** for a change ("make shot 3 about the warranty"), or **Start the storyboard again**. Then **Approve storyboard**. Every storyboard is checked: prices, ratings and other numbers must come from the brief or their real data, photos and the logo must exist, and shots are kept between 1.4 and 5 seconds. Without Claude, a template builds the storyboard from the offer, your notes and their website's own words, and makes no claims of its own.
3. **Animation.** The approved storyboard is animated with Three.js. The directing rules are built into the engine:
   - every shot morphs into the next (size, corners, ring, colour); pictures change with an iris wipe from the centre, never a cross dissolve;
   - the action stays dead centre;
   - the background keeps moving: flowing light in their colours, dust drifting in 3D, and speed lines when asked;
   - words rise from behind a mask one after another and leave the same way, with no fading or bouncing letters.

   **Render 1080p MP4** or **Render 4K MP4** draws every frame at its exact time and encodes it on your device with WebCodecs (H.264 where available), so no frames are dropped. 4K is offered when the device can encode it; Chrome on a recent phone or computer can. Browsers without WebCodecs record in real time instead.
4. **Sound design.** All of it is made in code with Web Audio and placed on the storyboard's cues: a whoosh under every morph, soft hits as the words land, a pullback when the camera pulls back, a riser into the first shot and a ding on the last. The music is either made in code (**pulse**: pad, bass and a soft beat; or **pad**) or **your own track** (royalty-free music from Pixabay Music or the YouTube Audio Library is free; long files are trimmed to the ad before uploading). With ElevenLabs, **Record** reads every shot's voiceover line in one take, cuts it into each shot's line from the word timings, stretches any shot whose line runs long, and ducks the music under each line. The mix is levelled to about −14 LUFS, the loudness Instagram, TikTok and YouTube play at.

Why it isn't AI video: the photoreal route (Higgsfield, Kling, ElevenLabs' Image & Video API) has no reliable free option, costs credits per clip and needs approval rounds per shot. ElevenLabs' Image & Video API also needs the Pro plan. Motion graphics made in code are free to render, look the same every time, and can be edited down to a single word. Claude writes the storyboard as data that the engine animates, not code that runs in the app, so a storyboard can never run anything else.

## Faceless videos

**Faceless videos** (in More) turns the faceless-channel playbook into a production line on your phone: model a video that's working, write original scripts in its format, add a voice and animated clips (or pictures), and post it to your channel from the app. It can also make one for you every morning ([Daily videos](#daily-videos)).

1. **Study a video that's working.** Paste its YouTube link (the title and channel fill in), its transcript (on a computer: **…more**, then **Show transcript**, then copy; the timestamps are removed for you) and, if you like, its views, length and your own notes. Claude works out its format: the hook (its style, length and a fill-in pattern), the structure as timed sections, the pacing (how often the picture changes, how the sentences are built, how often attention is reset), what keeps people watching, the title formula, the look, the voice and what to avoid. Rainmaker keeps that pattern and a fingerprint of the wording (every six-word run), never the transcript itself.
2. **Write videos in that format.** Type a subject or tap **Suggest subjects** (real, well-documented subjects, each with an angle of its own), then pick a length (**Short**: vertical, about a minute; **Long**: horizontal, about 8 minutes), the pictures (**Animated** clips from Grok in a style you pick, **AI images** from ElevenLabs, free **Stock photos** from Pexels, or **Bold text**), a voice and soft music. An animated video also gets its **Characters and world**: a recurring cast and setting, in the chosen style, that every clip shares so clips made one at a time still match. Claude writes an original script at the model's pace: its words a minute set the length, one idea per scene, written for the ear, with only facts it's sure of. Any six words in a row that match the model are caught and reworded before you see the script; if anything still matches, it's flagged with a **Reword them** button. **Write a week** writes 7 videos on 7 different subjects at once.
3. **Make the voice and pictures (or clips).** ElevenLabs reads each scene and returns its word timings. For an animated video, Grok then makes a clip for every scene at the same time (a minute or two), each as long as its scene's narration to the nearest second; the clip is slowed a touch to fill any gap, and Grok's own sound is left out. A clip started before the screen closed is collected next time and never paid for twice, one video's clips stop at a spending limit (US$5 for a Short, US$30 for a long video, or `XAI_VIDEO_BUDGET`), and **Delete the clips** frees their space once a video is posted. Each scene gets a stock photo (searched at the video's exact size, never the same photo twice in one video, with the photographer credited) or an AI picture (no text and no recognisable people), cropped and saved as a small JPEG. Edit any line or picture and only what changed is made again; a changed line's old voice is deleted, and so are a deleted scene's files.
4. **Preview and save.** The preview plays with the voice and music: each scene's clip (or slow zooms and pans on every picture), crossfades, and big captions that light up word by word. Clips stream from the app a piece at a time and are decoded frame by frame on the device for the MP4. **Save the video (MP4)** renders it on your device: 1080 × 1920 for a Short or 1920 × 1080 for a long video, 30 frames a second, with the sound mixed in. A long video is written to the file in pieces, so it fits in a phone's memory. On a phone, **Share to YouTube…** opens the share sheet for the YouTube app.
5. **Post it.** With your channel connected, **Post to YouTube** sends it from the video's page ([below](#post-to-youtube)). By hand: save the MP4, copy the title (pick from three), the description (with the Pexels credits added) and the tags, then follow the checklist.

YouTube's rules, in short: since July 2025 channels whose videos are mass-produced or repetitive can't earn money from them, so every video needs its own subject, angle and facts; and realistic AI pictures of real places or events must be marked as altered or synthetic content when you upload. The prompts, the copy check and the checklist are built around both, but you're the publisher: read each script before you post it.

What it costs: Claude for the studying and the scripts, ElevenLabs credits for the voice and any AI pictures (AI pictures need ElevenLabs' Pro plan or above), and for animated videos Grok Imagine by the second from your xAI account: US$0.03 a second with the default model at 720p, about US$1.80 for a one-minute Short and US$14 for an 8-minute video (the editor shows the price before you make the clips, and what each video has cost). Stock photos are free with a free Pexels key (`PEXELS_API_KEY`; Setup shows the steps), and Pexels asks for the credit that's added to the description.

### Post to YouTube

A finished video goes to your channel from its own page. It's free, and it needs a one-time Google setup of about 10 minutes: **Settings → Advanced → Post videos to YouTube** lists the steps (switch on **YouTube Data API v3** in the Google Cloud project, and add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; with Gmail already connected the keys are there, so only the first step is left). Then **Faceless videos → Videos → YouTube → Connect YouTube**.

- **Which Google account.** Use Google's "personal" kind of app, which needs no review by Google and whose sign-in doesn't lapse after a week. Only the Google account that made the project can connect, so the channel has to be on that account.
- **What Rainmaker may do.** Two permissions: add videos, and read the channel's name. The lasting key is saved sealed (`src/lib/mail/seal.ts`), separately from Gmail's, and is never sent to a screen.
- **How a post travels.** The phone makes the MP4, then sends it through the app in 4 MB pieces to an upload YouTube opened (`src/lib/youtube/`). A dropped piece is sent again from where YouTube says it got to; **Cancel** stops it, and if the last piece had already left, the screen waits to hear from YouTube and then says whether the video went up; nothing carries on after the screen is closed. The file YouTube gets is the one **Save the video** downloads. If part of the video didn't load, or the phone couldn't read one of its clips, the screen says so before anything is sent.
- **What YouTube is told.** The title, description and tags from the bottom of the page; **Public** (the start), **Unlisted** or **Private**; **Made for kids** (off); and **Has realistic AI scenes**, which is per post and off for cartoons, stock photos and bold text. The first two are kept for every post.
- **Limits.** YouTube allows about 100 uploads a day per Google project. When it says the day's allowance is used up, the box says to post tomorrow. If Google ends the connection, the box and the card say **Connect YouTube again**.

### Daily videos

**Faceless videos → Videos → Daily video → Make one every day.** Each morning from 5:00 in the owner's time zone, Rainmaker picks a subject that fits the channel and hasn't been made, writes an original script, and makes the voice and the clips or pictures: one Short a day. Nothing is posted by itself. The finished video waits under **Waiting for your OK**, and Today shows **Post today's video**: one tap on that line, or on **Post** in the card, opens the video and posts it as it is. Tapping its name opens it to watch first.

- **What it's made with:** the format to follow, what the channel is about, the pictures (animated clips are the start), the animation style, the voice and soft music.
- **It's made a step at a time** (`src/lib/faceless/daily.ts`). While the app is open, the app nudges it along every minute or two; while it's closed, the scheduler's check carries on with it ([While the app is closed](#while-the-app-is-closed)). Only one step runs at a time, and a clip Grok is still drawing is collected by a later step (hours later too, while Grok still has it), never ordered twice. Without the scheduler, the day's video is made when the app is next opened.
- **What keeps the bill and the storage in check:** one a day; at most 3 wait at a time, and while they wait no new one is made (so it stops when you stop posting); each video keeps its own clip limit (US$5 for a Short); and 2 days after a daily video is posted its voice and clips are removed (once: made again, they stay), while it stays on YouTube and its script stays in the list. The list holds 100 videos: when it's full, the daily video posted longest ago leaves it.
- **When something stops it** (Grok out of credits, a scene the safety filter refused, the writer unreachable), the card and Today say what. A video that's part made is finished with **Open it**, then **Make the rest**; a day whose script couldn't be written is tried again ten minutes later, up to four times, and so is a clip that keeps failing. If it needs the owner while clips are still being drawn, those are collected first (they're paid for either way) and nothing more is ordered.
- **Switching it on never makes one on the spot**: after 5:00 the first is the next morning's, and **Make one now** is the button for today. Switching it off also stops the one being made, even while its script is still being written.
- Animated clips come to about US$1.70 a day from the xAI account, about US$50 a month; the card shows the figure for the model in use.

## Email from your Gmail

Rainmaker sends email from your own Gmail account, with what an email service gives you built in. There's no email service to pay for, and every email shows in your Gmail's Sent folder like one you wrote.

**What it does**
- **Send now or later**, to one person or up to 50, with Cc, Bcc, files (up to 4 MB each) and a reply-to address. **Send later** works to the minute; scheduled emails can be sent now, moved or cancelled until they go out.
- **Templates** with blanks (`{{first_name|there}}`, `{{business}}`, `{{city}}`, `{{owner_name}}`, `{{calendar_link}}` and more) filled in for each person.
- **Contacts and lists**: add them by hand, paste addresses or a CSV, or bring in every lead and customer with an email address.
- **Follow-up sequences**: a few emails days apart. Each person's emails stop by themselves when they reply, unsubscribe or bounce. Each sequence either waits in the Inbox for your OK or sends by itself.
- **Newsletters**: one email to everyone on a list, each personalised, with your postal address and a one-click unsubscribe link (the `List-Unsubscribe` headers Gmail and Yahoo ask bulk senders for). It goes out a little at a time within your daily limit, so a big list takes a few days. **Send a test** first.
- **Opens and clicks** (both optional; opens are a rough count because some email apps load images by themselves and others never do), **replies** (read from your Gmail and grouped into conversations, with a guess at the mood: interested, a question, not interested, asked to stop, away), **bounces** and **unsubscribes**. All of it is on each email, in the 30-day numbers and in the log.
- **The do-not-email list**: unsubscribes, bounces and people who ask you to stop land on it by themselves; nobody on it is emailed again (receipts excepted unless the address bounced).
- **Daily limits**: a limit you set, never above 450 a day for a Gmail address or 1,800 for Google Workspace (safely under Gmail's own 500 and 2,000). Emails over the limit wait and go out later.
- **Tell another app**: an address Rainmaker calls after every send, open, click, reply, bounce and unsubscribe (for Zapier, Make or your own app), signed with a secret so it can check the call came from Rainmaker.
- **Will it land in inboxes?**: for an address on your own domain, a check of its SPF, DKIM, DMARC and MX records, with the exact record to add when one is missing.

**Agents and Autopilot** use the same tools ([above](#how-the-agents-run)). The **Email Manager** agent reads new replies, answers the easy ones, moves interested leads to Replied, stops emailing anyone who asks, and makes a task for each reply that needs you. Agents' emails wait in the Inbox for your OK unless you switch on **Let agents send emails by themselves** (Email → Settings), which has its own daily limit. The copilot sends only after you say yes.

**Finding email addresses**: **Find their email** on a lead (and Autopilot, for leads without one) reads the business's own website and contact pages, respecting its robots.txt. With `FIRECRAWL_API_KEY` it also reads pages that need a browser and searches the web for the business. Addresses on the business's own domain come first; one found anywhere else is marked to check before you send.

**How it works**: Google sign-in with the `gmail.modify` permission (send, read replies, add the Rainmaker label), PKCE and a refresh token sealed with a key made from your Google client secret. Emails are built as standard MIME and sent through the Gmail API. While the app is open it asks the server about once a minute to send what's due, move follow-ups and newsletters along and read new mail (Gmail's history, so only what changed). So scheduled emails and follow-ups go out on time while the app is open on any device; when it's closed, they go out at the next check from an outside scheduler ([While the app is closed](#while-the-app-is-closed); Vercel's Hobby plan runs its own schedules once a day at most). Code: `src/lib/mail/`.

**Set it up** (Setup → Send email from your Gmail walks you through it; about 10 minutes):
1. In [Google Cloud](https://console.cloud.google.com/apis/library/gmail.googleapis.com), signed in with the Gmail you'll send from, turn on the **Gmail API**.
2. In Google Auth Platform, choose **Personal use** and create a client of the type **Web application**. Under Authorized redirect URIs add `https://your-app/api/mail/google/callback` (Setup shows your exact address with a Copy button).
3. Add the client's ID and secret to Vercel as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and redeploy.
4. Open **Email** and tap **Connect Gmail**.

## Autopilot

Once a day (the first check of the morning from the outside scheduler, see [While the app is closed](#while-the-app-is-closed); or Vercel Cron at 13:17 UTC when `CRON_SECRET` is set, see `vercel.json`), or whenever you press **Run now**, Autopilot:
1. Searches the next niche and city in rotation, audits each website, and saves the businesses above your minimum score.
2. For the best few new leads: builds a demo AI receptionist from their website (a private link, up to 12 conversations a day), writes a personal email and a 3-step follow-up sequence pitching the product their audit points to, and builds a sample ad campaign with custom art in their brand colours.
3. Drafts follow-ups on days 3, 7 and 14 until they reply, and a nudge to anyone who started checkout but didn't finish.
4. Onboards new paying clients (above).
5. Emails you a summary.

Everything waits in your Inbox for approval unless you turn on auto-send. Auto-send is email only. It needs Gmail connected and your postal address in Settings, only sends emails that include that address and an opt-out line and have no `[placeholders]` left, and stops at your daily cap. Autopilot never calls or texts anyone.

## The copilot

Open it from **Copilot** at the top of the sidebar, the orb in the phone's top bar, or Ctrl+K (Cmd+K on a Mac); Ctrl+K again closes it and hangs up. Press the mic and talk, or type (the mic switches a typed chat to voice). It opens with what changed since you last talked to it: new leads, replies, sales, drafts waiting, tasks due and AI guide trials ending. It stays open while it moves you between screens, so one conversation can cover several jobs: "Find 20 dentists in Toronto that need a website, save the best five and draft an email to the top one."

**What it can do**
- **Drive the screen:** open any screen (a lead, a campaign, a search, an agent goal), read what's on it, click buttons, tabs and switches, type into fields, pick from dropdowns, and point at things when you ask where something is.
- **Work the CRM directly:** find businesses, audit websites, save leads, update stages and notes, send and schedule emails from your Gmail (after your yes), check and answer replies, set up follow-ups and newsletters, find a business's email address, draft messages and cold call scripts for your approval, write ad campaigns, add tasks, research the web, start the Claude agents (after your yes: each run spends Claude credits), and run the AI website guide offer (size it, build it, test it, pitch it, start the trial after your yes, report on it and teach it). These are the same tools, rules and validation the agents use: texts and call scripts become drafts, and no email goes out until you say yes.
- **Know the software and your account:** a built-in guide covers every screen, button and workflow (`src/lib/copilot/guide.ts`), and a live snapshot covers your pipeline, inbox, tasks, Autopilot, store, prices, sales and which keys are connected.

**What it won't do without you:** it asks before anything that sends, deletes or discards, cancels a subscription, changes prices, charges money or turns on auto-send, and those clicks are refused unless it has your yes. It never types passwords or API keys. It acts as you, through the app's own sign-in-protected endpoints, so it can't do anything you couldn't.

**How it works:** an ElevenLabs agent (Claude Sonnet 5.5 inside) with 26 tools that run in your browser. Screen tools act on the page; CRM tools call `/api/copilot/tool`; the snapshot comes from `/api/copilot/state`. The agent is private: your signed-in browser gets a one-conversation token from `/api/copilot/session`. The agent is already built in this agency's ElevenLabs workspace (`agent_6701m80nkwe4ekh9nkkcjbtj81ns`), and six tests (checks the live state, opens the pipeline, searches with the right niche and city, opens the prices screen, refuses API keys, asks before cancelling) passed 12 of 12 runs. They're attached to the agent, so you can rerun them in ElevenLabs.
- Its prompt and tools are in `src/lib/copilot/spec.ts`. It syncs itself: when you open it after a deploy that changed them, the app pushes them to ElevenLabs first (or creates the copilot if your key belongs to another workspace). **Settings → Connections → Copilot → Sync copilot** does the same by hand.
- Without `ELEVENLABS_API_KEY` it still opens screens, answers how-to questions from the guide and points at things on the screen.

## Trading lab

**More → Trading lab.** A separate part of the app, nothing to do with the agency work: it tests stock-market trading rules on past prices and then runs them with pretend money. It follows the ALPHA framework (Architecture, Logic, Proof, Harness, Adapt) one layer at a time. Each step runs, checks its own work and saves a fingerprint of its result, and a later step can only be built on steps that passed.

**Pretend money only.** The broker is [Alpaca](https://alpaca.markets)'s paper account: real prices, pretend dollars. `src/lib/trading/alpaca.ts` holds two addresses, Alpaca's market data and its paper-trading API. The real-money address isn't in the code, and a real-money account's keys (they start with `AK`; a paper account's start with `PK`) are refused before any request is made. This is a tool for seeing how a rule behaved in the past. It isn't investment advice, and a rule that tested well can still lose money.

**Built so far: the research half and the paper bot**, the guide's steps 1 to 7 and 9 to 11. The weekly review (Adapt, steps 13 to 15) comes next.

| Tab | Step | What it does | The check it ends with |
|---|---|---|---|
| Architecture | 1. Settings and house rules | The tickers, the growth and safe funds the Core may use, the starting money, the training days and the locked test days, and the cost of a trade. The six house rules are shown, and the paper account is connected here. | Both keys are there and neither is a real-money key (checked without showing them). Alpaca itself confirms them at the first download. |
| Logic | 2a. Prices | Daily prices for every ticker, adjusted for splits and dividends, from Alpaca's market data. One download at a time. | Every ticker came back with prices up to the newest day. A fund that sent nothing, or whose prices stop early, is named and left out of every step. |
| Logic | 2b. Asset study | On the training days only, for each fund: does it **keep going** after a new 50-day high, does it **snap back** after a sharp drop, how much better are its days above the 200-day average than below (the trend gap), and how big are its moves on calm and jumpy days. Plus a map of how closely each pair of funds moves together. | The same study with every later price cut off comes out identical. |
| Proof | 3. Honesty checks | The backtest is tested before it's believed. A planted edge must be found at its true size, pure noise must show nothing, a signal that peeks at tomorrow must be caught, and the cost of a trade must come off each trade exactly (the same trades are run with the cost and without). Every real signal is recomputed with the future cut off at 30 random dates, and the whole backtest is replayed the same way. | All of them pass. |
| Proof | 4. The Core | The growth fund with the biggest trend gap, held while it closes above its 200-day average. Below it: the safe fund that did best on those days and doesn't move with it, or cash if none did. | Still made money with five relatives of the rule and at double the cost, then on its one run on the locked days. |
| Proof | 5. Short-term ideas | Two rules, **Dip Buy** and **Breakout**, tried on every fund and put through six gates: it fits the fund's label, made money, traded often enough, its winners outweigh its losers 1.3 to 1, its relatives made money too, and then one run on the locked days. | The funnel adds up (each gate lets through no more than the one before it), and every idea's training figures come out identical with all later prices cut off. |
| Proof | 6. The portfolio | The Core plus up to three ideas at a fifth of the account each, added one at a time while each makes return for drawdown better: one idea per fund, and none that move together. Half size on jumpy days is tested too. The ideas left over wait on the bench. | The whole lineup's one run on the locked days. It isn't a first look: each part has already had its own run on those days, and the card says so. |
| Proof | 7. Quarterly repick | Chooses the ideas again at each of the last 11 quarter-ends, from prices up to that day only, and compares the result with the Core alone, once for each new quarter-end and each list of funds. **Repick as of any date** does one by hand. | A repick with later prices cut off chooses exactly the same ideas. |
| Harness | 9. The paper bot | Trades step 6's portfolio on the paper account by itself. Its **evening run** (from 7:00 PM New York time, when the broker takes orders for the next open) books what filled, compares its books with the account, downloads fresh prices, applies the safety limits and queues tomorrow's orders in whole shares. Its **morning check** (from 9:35 AM) books the fills, sends the buys that were waiting for sells, and puts a stop order under each new short-term trade: 8% under a Dip Buy, 10% under a Breakout. A **dry run** shows what it would do tonight, or would have done on a past date, with nothing sent. | Before it may start: the paper account answers and can borrow as the backtest assumes; on each of the last 60 evenings it would have ordered exactly what the backtest filled the next morning; asked twice about the same evening it gives the same orders under the same names; and every order is a whole number of shares. |
| Harness | 10. Safety limits | Lines set before it trades. A fall of more than 3% in a day: no new short-term trades that night. More than 5%: the bot pauses itself until you resume it. Further under its high than the worst fall in testing: no borrowing until half of that is won back. Through all of them the Core still switches, open trades still close and stop orders stay. **Pause**, **Resume** and **Sell everything** are buttons. | Each limit is tried by itself on a made-up evening, with the bot's real decisions and nothing sent. |
| Harness | 11. Schedule and alerts | When the runs happen, in New York time and yours, and messages on Telegram: what the evening run ordered, what filled in the morning, straight away when something stops a run, and at 11:30 PM New York time if the evening run still hasn't finished. | The card says whether background checks are arriving, which is what lets the bot run with the app closed, and whether the last alert reached Telegram. **Send a test alert** shows one arriving. |

- **Run the remaining steps**, at the top, runs whatever isn't up to date, in order, and stops at the first step that can't run, saying why.
- **Out of date.** Each result remembers the fingerprints of the prices, the settings and the earlier steps it was built on. Change one and everything built on it is marked **Out of date** until it's run again; nothing else is touched.
- **The locked test days are used once per strategy.** A strategy is its rules and its funds, and nothing else. The first run of a Core, an idea, a lineup or a quarterly replay on those days is written to a ledger (the card at the bottom of Proof) with the days and the money it ran with. Running the step again shows the saved result, not a new test, and that stays true when the first locked day is moved or the starting money or the cost changes: the card then says which settings the saved run used. Only a strategy that hasn't been tested yet uses the new ones.
- **A repick asked for by hand is on the record too.** A repick reads its most recent year by design, and from the first locked day on that year is made of locked days. So the first time one is asked for as of such a day it's written to the ledger before its answer is shown, and asking again for the same day and the same list of funds shows the saved answer.
- **What's traded** (the lineup) is what step 6 proposes, until the paper bot has started. After that it changes only through the bot's own logged rules.
- **When the bot runs.** The server decides, on New York time. While Rainmaker is open it asks every five minutes whether a run is due. While it's closed, the background check asks every half hour, if that's set up (**Setup → Keep working while the app is closed**). Without it the bot only runs while the app is open on a phone or a computer, and step 11 says so.
- **It can't order twice.** Every order carries a name made from the bot's tag, the day it's for, the holding, the fund and the side. The bot looks an order up by its name before sending it, the broker refuses a name it has already seen, and only one run happens at a time. A run that was cut off halfway is finished at the next check without repeating what got through.
- **It stops rather than guess.** If the account doesn't match its books (shares sold by hand in Alpaca's dashboard, say), the evening run places no orders, says what differs, and waits for **Use the account's numbers** or **Sell everything**. If today's prices haven't arrived, it tries again at its next check. It never sends a sale or a stop order for more shares of a fund than the account holds, which a paper account that can borrow would take as selling short.
- **If no morning check arrives** between 9:35 AM and 4:00 PM New York time, the evening run books the fills. A new short-term trade then has no stop order until that evening, and the buy half of a Core switch is ordered again for the next open, a day late.
- **Start fresh** (bot off, paper account empty) clears the bot's books and history and takes whatever portfolio the Proof steps say now.
- **The copilot can read the lab and switch its tabs, and nothing else.** An AI helper never runs a step, starts the bot or sends an order. The Pause, Resume and Sell everything buttons stand in for the guide's plain-English commands.
- **Not the guide's third bot test.** The guide also tests that "an AI call expires". That belongs to its optional AI layer, which isn't built, and step 9 says so.
- **Prices.** Alpaca's daily prices from every US exchange where the account is allowed them (free for anything older than 15 minutes), otherwise from the one exchange (IEX) a paper account always gets; the Prices card says which. Bitcoin is studied beside the funds but never traded, because its market has no opening auction.

**Where the guide leaves a definition open, the app's own is used**, and each is on screen under **How these are measured**. A new high is a close above every close of the 50 days before. A sharp drop is a 2-day RSI under 10. A jumpy day is one where a fund's last 20 days of moves are bigger than their usual size over the past year. "Made money" means a return above zero after costs. Return for drawdown is the return per year divided by the worst fall. A Breakout gets a 10% stop (the guide gives the Dip Buy's 8%), and borrowed money costs 6.5% a year (a setting).

**Where the guide's folders went.** The guide builds a folder of Python on a computer that has to stay on. Here it's part of the app, so it runs on the hosting and works from a phone.

| The guide's | Here |
|---|---|
| `data/` | one saved record per ticker |
| `src/` | `src/lib/trading/`: the rules are in `signals.ts`, which the backtest and the bot both read |
| `results/`, `reports/` | each step's saved result, with its check and fingerprint |
| `config/` | the settings, and the lineup once step 6 has run |
| `logs/` | the ledger of locked-day runs and of repicks asked for, and the paper bot's log on the Harness tab |
| `state.json`, the lock file, the `PAUSE` file | saved records: the bot's books (what it holds, what it queued, its last runs), the one-run-at-a-time lock, and the pause that the Pause button or the 5% limit writes |
| the tick script in the computer's scheduler | the open app's five-minute heartbeat and the background check (`/api/cron/tick`) |
| `dashboards/` | the Trading lab screen |
| `tests/` | `tests/trading.test.ts`, and the checks every step runs on itself |
| `CLAUDE.md`, `AGENTS.md` | the same two files in this folder, with the house rules and My Settings |
| `.env` | the hosting's settings (`.env.example` is the template) |
| `ai_calls/` | not built: it belongs to the optional AI layer |

**Set it up** (Trading lab → Architecture shows these steps with buttons; about 5 minutes):
1. Make a free [Alpaca](https://app.alpaca.markets/signup) account. There's no need to open or fund a real-money account.
2. In Alpaca's dashboard, switch to **Paper Trading** (top-left corner), and on Home press **Generate New Keys**.
3. Add the Key and the Secret to Vercel as `ALPACA_API_KEY` and `ALPACA_SECRET_KEY`, and redeploy. Don't paste either into a chat. The app checks they're there without ever showing them.
4. Press **Run the remaining steps** and let the research steps finish. Then, on the Harness tab, run the bot's own checks, try each limit, and press **Start the bot**.
5. Optional, for alerts on Telegram (**Setup → Trading lab: alerts on Telegram** has the steps): ask BotFather for a bot with `/newbot`, add its token to Vercel as `TELEGRAM_BOT_TOKEN`, and redeploy. Then on the Harness tab tap **Get a code**, send the code to your bot, and tap **Connect**: that's how the app learns which chat is yours.
6. So the bot runs while the app is closed: **Setup → Keep working while the app is closed**, a free scheduler that calls the app every half hour.

**Not built:** the guide's optional steps, which are AI-invented rules (4B), the daily stock screener (4C), the macro filter (5B), the Fed-statement AI layer (7) and its scheduled check (10).

Code: `src/lib/trading/` (unit-tested modules with no server code in them, plus `lab.ts`, which runs the steps, `bot.ts`, which runs the paper bot, `telegram.ts`, and `alpaca.ts`, which talks to the broker), `src/components/trading/` and `src/app/api/trading/`. The bot's sums are in `botplan.ts` (what to order, the limits, order names) and `clock.ts` (what's due on New York time), both unit-tested.

## Use it on your Android phone

Rainmaker installs on Android as an app: Chrome adds it to your home screen and app drawer, and it opens full screen like a normal app. Your phone needs to reach it over the internet, so you host it once (free tiers work). You can do every step below from your phone's browser.

**1. Put the code on your default branch.** Vercel deploys a repository's default branch (in this repo, `ccr-e923554b-5tyguk`). Merge the `ccr-1339edef-a0joj9` branch into it on GitHub with a pull request. The pull request page has a Merge button.

**2. Create a Vercel project for Rainmaker.**
- On vercel.com, choose **Add New → Project**, import the `speechify` repository, and set **Root Directory** to `rainmaker`.
- Add these environment variables:
  - `APP_PASSWORD`: pick a password. Required, because anyone could open the site without it.
  - `ANTHROPIC_API_KEY`: switches on Claude for ads, emails and agents. Optional.
  - `GOOGLE_PLACES_API_KEY`: searches Google Maps and shows its ratings and review counts. Optional.
  - `ELEVENLABS_API_KEY`: the store's AI sales assistant, demo receptionists, voiceovers and ad art. Optional.
  - `STRIPE_SECRET_KEY`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`: take payments in the store. Optional, and for Stripe you don't add it by hand: see "Connect payments" above.
  - `CRON_SECRET`: any long random string, so Vercel's own schedule can start Autopilot once a day. Optional, and not needed once Setup → Keep working while the app is closed is done.
  - `PEXELS_API_KEY`: free stock photos for Faceless videos. Optional.
  - `XAI_API_KEY`: animated clips for Faceless videos, from xAI's Grok. Optional, paid by the second.
- Tap **Deploy**.
- If opening the site shows a Vercel sign-in page instead of Rainmaker's, Vercel's own login wall is on. New projects put it in front of `.vercel.app` addresses too. In the project, open **Settings → Deployment Protection** and limit **Vercel Authentication** to preview deployments, or turn it off. `APP_PASSWORD` still locks the app.

Your GTA site is a separate Vercel project and isn't affected.

**3. Add a database.**
- In the new project, open **Storage → Create Database → Neon (Postgres)** and connect it to the project. This sets `DATABASE_URL`.
- Open **Deployments**, then **Redeploy**.

Without a database, Vercel forgets your data whenever its servers restart. The app shows a warning until you connect one.

**4. Install it.**
- Open your Vercel URL in **Chrome** on Android and sign in.
- Tap **Install** in the top bar, or Chrome's **⋮ menu → Install app**.
- Rainmaker now has its own icon and opens without the browser bar. Long-press the icon for shortcuts to Find clients, Pipeline, Inbox and Ad Studio.

### What's built for the phone

- **Tab bar** at the bottom (Today, Find, Pipeline, Inbox, More), with large tap targets and room for Android's gesture bar. More has six main entries; Agents and Playbooks are under Advanced.
- **Find clients near me:** tap the target icon next to the city to search around where you're standing, and tap it again to go back to the city. Good for walk-in prospecting. The app remembers the last place you searched.
- **Rainmaker's own client finder, no Google needed.** It never scrapes Google Maps or directories (their terms forbid it, and they block it). Instead it combines:
  - **OpenStreetMap**, the free world map, searched through Nominatim. Good for dentists, salons, gyms, restaurants, vets, lawyers, realtors and accountants.
  - **City business-licence lists**, published as open data by Toronto, Vancouver, Calgary and Edmonton. They include the contractors OpenStreetMap lacks: Edmonton alone lists 122 licensed roofing businesses. Toronto's list also covers GTA contractors licensed to work in Toronto, so Oakville or Vaughan searches use it too.
  - **Claude web research**, with an `ANTHROPIC_API_KEY`. When the free sources find fewer than 20 businesses (a small town, say), Claude searches the web for the niche in that town. Roughly 10–30 cents a search.
  - **Rainmaker's crawler**, which visits each business's own website: it finds sites no listing had (by trying the domains the name suggests and checking the page), reads the phone, email and address from the homepage and contact page, and audits the gaps you sell against. It identifies itself and follows each site's robots.txt.
- **Google Maps as an option** (`GOOGLE_PLACES_API_KEY`). The search then runs on Google Maps and shows its ratings and review counts, under the "Google Maps" credit Google asks for. Google's terms let an app keep a place's **ID and nothing else** Google says about it, so:
  - A business you save keeps Google's ID plus what Rainmaker's crawler reads on the business's **own website**: its name, phone, email and address, and the website check. Google's name, address, phone, link, position, rating and review count are not saved, and neither is anything worked out from them (the saved score leaves the rating out).
  - Its Google listing (name, phone, rating, reviews) shows again, fresh, under **On Google Maps** when you open the lead. It is looked up by the ID each time and never stored.
  - A business with no website of its own to read (none listed, a Facebook page, a site that's down or asks not to be read) is saved **without a name**, labelled with your own search words ("Roofer near Halifax, NS (from Google Maps)"). Opening it shows who it is, and you can type your own name for it.
  - Agents, the copilot and Autopilot only ever get the cut-down form, so nothing of Google's but the ID reaches a run log or an AI provider. They skip the businesses with no website to read.
  - Leads saved from Google by older versions are cut down the same way the first time the data loads.
- **Pipeline:** one stage at a time, with swipeable stage tabs and a **Move to** menu on each card. Drag-and-drop doesn't work with touch, so this replaces it.
- **Lead screen:** big **Call, Text, Email, Website, Directions and Share** buttons. They open your phone's dialer, Messages, Gmail and Google Maps.
- **Inbox:** tap a message to read it full screen, then send it from your own email or Messages app, or **Share** it to WhatsApp or any other app.
- **Ads:** **Share image** sends the finished ad creative straight to Instagram, WhatsApp or Gmail.
- **Share to Rainmaker:** in Google Maps or Chrome, tap Share on a business and pick Rainmaker. You can turn it into a lead (with a website audit) or make sample ads for it.
- **Stays signed in** for 6 months. An **offline screen** appears when you lose signal, and the app pulls fresh data when you switch back to it.
- **Updates itself.** A phone app stays open in the background for days, still running the code it loaded. When you come back to it after a new version has been deployed, it loads that version by itself. If you were in the middle of something (text typed, a job running, a panel or the Copilot open) it doesn't: it shows **New version ready** with a **Refresh** button, so nothing half-done is lost. HQ in 3D reloads itself the same way.

On Vercel's free plan, each agent run is limited to 5 minutes, which covers typical runs. Every step is saved as it happens. If a run outlives its server, it's marked stopped instead of hanging.

## Deploying elsewhere

- **With Postgres** (`DATABASE_URL`): any Node host works, serverless included. Data is shared by every server instance. All writes are compare-and-set, so simultaneous edits from your phone, your laptop and running agents don't overwrite each other.
- **Without a database:** data lives in one JSON file (`.data/db.json`, or `DATA_DIR`). Use this on your own computer or a single server with a persistent disk:

  ```bash
  npm run build && npm start      # port 3100
  ```

  To install it on your phone from your own computer, the phone needs an HTTPS address. A tunnel such as Cloudflare Tunnel provides one.

**Set `APP_PASSWORD`** on any public deployment. Without it, anyone with the URL can use your data and your API credits.

**Set `RM_BUILD` when you build** on a host other than Vercel, to anything that changes with each deploy (the git commit, say): `RM_BUILD=$(git rev-parse HEAD) npm run build`. It's how an app left open notices a new version (see "Updates itself" above). Vercel needs nothing: each deployment's own id is used.

## Not built yet

Rainmaker is deliberately smaller than GoHighLevel. It does **not** have:
- A phone system or SMS sending. Email goes out from your Gmail ([above](#email-from-your-gmail)), not a sending service of its own. AI receptionists answer calls through ElevenLabs; you connect the phone numbers (yours or Twilio's) in ElevenLabs, from the onboarding checklist.
- Funnels or a website builder, calendars or booking pages, invoices or one-off payment links, or membership sites. Payments cover the store's subscriptions only.
- White-label or SaaS reselling of the software itself. The store sells your services, not Rainmaker logins.
- A client portal. Clients manage card billing in Stripe's billing portal (you open it from Sales) and PayPal billing in PayPal.
- A Play Store app (it installs from Chrome as an app; [PWABuilder](https://www.pwabuilder.com) can package it for the Play Store if you want one)
- Multi-user accounts (one shared password)

Reporting is basic. Data lives in a single JSON file. Pair Rainmaker with the tools you already use for those jobs.

## Develop

```bash
npm run typecheck
npm test          # 354 unit tests: website audit, scoring, ad limits/CSV, OpenStreetMap search (Nominatim and Overpass), city licence data, the crawler (robots.txt, contacts, website finding), Claude research parsing, provinces/states and place parsing, niches, seed data, playbook sources, concurrent storage writes, the store catalog and margins, yearly pricing and price overrides, Stripe form encoding and webhook signatures, sales stats, onboarding plans, Autopilot's targeting, follow-up timing and auto-send rules, the copilot's screen matching, guide and live snapshot, which pages are public, video and motion ad storyboards, Reddit buyers, the HQ in 3D feed and its hosted page, and what an open app does when a new version is live, the Setup list, Faceless video pacing, captions, timing, the copy check and animated clip lengths, prices and budgets, who does the AI work and the switch to the ElevenLabs agent, email from Gmail (building messages, tracking, unsubscribes, sequences, sending limits), the background check (its private address, the owner's clock, the small summary it reads), what's kept of a Google Places result, posting to YouTube (what's sent, the 4 MB pieces, what its answers mean), daily videos (when one is due, what stops it, the clean-up, what Today says), the Trading lab (averages and RSI, each rule's signals, that no rule looks ahead, the backtest's order of a day, its costs, stops and interest, its four honesty checks, the asset study, picking the Core, the funnel's gates, building the portfolio, the quarterly repick, the settings it refuses and what a typed number means, how it writes numbers, that the broker client holds two addresses and never follows a redirect, and the paper bot's sums: that it orders what the backtest filled, whole shares, order names, an evening's plan, the safety limits, and what's due on New York time), and that no screen shows a technical setting name
npm run build
```

Project layout:

```
src/app/                 pages (Today, prospects, pipeline, inbox, ads, agents, autopilot, sales, sell, playbooks, settings) + api/ routes
src/app/store/           the public store: home, product pages, thanks, terms, privacy (store.css is its stylesheet)
src/app/demo/            a prospect's private demo receptionist
src/components/          UI (Sidebar, ProspectFinder, Board + LeadDrawer, Inbox, AdStudio + Creative, AgentConsole, …)
src/components/store/    store UI: the AI assistant (ElevenLabs React SDK), checkout, plan and product cards
src/components/copilot/  the copilot panel and its screen tools (read, click, fill, point)
src/lib/copilot/         the copilot's prompt and tools, guide, screen map and live snapshot
src/lib/catalog.ts       what the store sells: plans, products, prices, unit costs, margins, recommendations
src/lib/payments/        Stripe and PayPal (REST, no SDKs), orders, webhooks, onboarding after payment
src/lib/elevenlabs/      agents (sales assistant, receptionists, demos), text to speech, image art
src/lib/autopilot/       the daily run: plan.ts decides (pure, tested), run.ts does
src/lib/background/      working while the app is closed: the private address's key, when the morning jobs are due, and the check itself
src/lib/prospecting/     OpenStreetMap + Google Maps search, website audit, scoring; own-site.ts is what's kept of a business found on Google
src/lib/claude/          Claude client, ad campaigns, outreach, web research
src/lib/agents/          agent roster, CRM tools, runtimes (Managed Agents, Messages API, demo)
src/lib/niches.ts        18 niches: map tags, offers, angles, pain points, sourced values
src/lib/playbooks.ts     client-finding playbooks with sources
src/lib/store.ts         storage: Postgres (DATABASE_URL) or a JSON file; repo.ts holds the domain operations
src/lib/brief.ts         the few facts frequent checks need, saved beside the main document so they read a kilobyte, not everything
src/app/manifest.ts      installable app (PWA): icons, shortcuts, share target; public/sw.js is the service worker
src/components/AppSync.tsx  what the app does when it comes back on screen: fresh data, or the new version (src/lib/build.ts)
src/lib/trading/         the Trading lab: signals.ts (the rules), engine.ts (the backtest), checks.ts, study.ts, research.ts, repick.ts; lab.ts runs the steps, alpaca.ts is the broker (paper only); the paper bot is bot.ts (its runs), botplan.ts (its sums), clock.ts (New York time) and telegram.ts (alerts)
src/components/trading/  its screen: the steps, their charts and tables, and Harness.tsx for the paper bot
src/lib/setup.ts         Setup: what's connected and plain steps for the rest (the only place that names a setting)
world/hq.html            HQ in 3D, one self-contained page; src/lib/world/ builds its live feed and hosts it at /hq
public/vendor/           third-party files the app serves itself (Three.js r128, two fonts), with their licences
docs/research.md         the research, with sources and caveats
docs/pricing.md          store pricing: costs, margins, sources, ElevenLabs' terms, compliance
vercel.json              the daily Autopilot schedule
```
