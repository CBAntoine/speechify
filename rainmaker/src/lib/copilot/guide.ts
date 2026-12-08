// What the copilot knows about Rainmaker: one entry per screen or workflow,
// with the real button and field names. The copilot's how_to tool reads it,
// and the copilot answers from it locally when the AI isn't connected.
// Shared by the server (the agent prompt lists the topics) and the browser.

export interface GuideTopic {
  id: string;
  title: string;
  /** Words people use when they ask about it. */
  keywords: string[];
  text: string;
}

export const GUIDE: GuideTopic[] = [
  {
    id: "overview",
    title: "What Rainmaker does",
    keywords: ["overview", "what", "can", "do", "features", "help", "start", "everything"],
    text: "Rainmaker is a CRM for an AI agency that sells to local businesses. It finds clients (map search plus website audits and an opportunity score), runs the pipeline with Claude agents that draft outreach for approval, makes tailored ad campaigns with custom art and audio, sells every ElevenLabs-powered service through a public store with Stripe and PayPal subscriptions and an AI sales assistant, and runs Autopilot every day to prospect, pitch, follow up and onboard paying clients. Screens: Today, Find clients, Pipeline, Inbox, Ads, Faceless videos, Autopilot, Money (Sales and Store & pricing), HQ in 3D, Settings and Setup; Agents and Playbooks are under Advanced.",
  },
  {
    id: "today",
    title: "Today (home dashboard)",
    keywords: ["today", "home", "dashboard", "summary", "attention", "next"],
    text: "Today shows a greeting with a Find clients button, the Ask Rainmaker bar (it opens the copilot, for voice or text), a Finish setting up list while something isn't connected yet (each item opens its plain steps on the Setup screen), one row of numbers (monthly revenue from paying clients, open deals in the pipeline, hot leads with a score of 70+, and what's waiting on you: drafts and tasks due), Do next (approvals, failed payments, onboarding that needs you, tasks due, hot leads, Reddit buyers, replies) and Just happened (the latest activity).",
  },
  {
    id: "find_clients",
    title: "Find clients (prospecting)",
    keywords: ["find", "clients", "prospects", "search", "leads", "niche", "city", "near", "businesses", "prospecting"],
    text: "Find clients searches a niche in a city: pick the Niche, Province or state and City (or the target icon for near me), set Radius, then Search. Results come from OpenStreetMap, city business-licence lists, Claude web research (with an Anthropic key) and Rainmaker's crawler, or from Google Maps when it's connected (Settings → Advanced, GOOGLE_PLACES_API_KEY). With Google, results show Google's rating and review count, and a business added to the pipeline keeps only Google's ID plus what its own website says (name, phone, email): Google's terms allow no more. One with no website to read is saved without a name. Each result has an opportunity score 0-100 and the gaps you can sell against (no website, no online booking, slow site, not running ads, few reviews...). Filter with the Show only chips, then add the best ones to the pipeline. The side panel shows what a customer is worth in that niche and offers that convert.",
  },
  {
    id: "scoring",
    title: "How prospects are scored",
    keywords: ["score", "scoring", "hot", "warm", "opportunity", "audit", "gaps", "signals"],
    text: "The website audit checks HTTPS and mobile, speed, online booking (24 tools), chat and text widgets, ad pixels and analytics, contact form and tap-to-call, schema markup, copyright year, social profiles and the site platform. Each gap becomes a signal with a severity and the service it sells. The score adds need (gaps) and ability to pay (reviews, an existing ad pixel, the niche's typical retainer). Hot is 70+, warm is 45+.",
  },
  {
    id: "pipeline",
    title: "Pipeline and leads",
    keywords: ["pipeline", "lead", "leads", "stage", "board", "move", "deal", "kanban", "won", "lost", "contacted"],
    text: "Pipeline is a board (or list) with stages New, Contacted, Replied, Meeting, Proposal, Won and Lost. Drag cards between stages, or open a lead and change the Stage dropdown. A lead opens in a side panel with tabs Overview (quick actions, contact name, email (Find their email looks on their website and the web), phone, website, deal value per month, next step, website check; a lead found on Google also has On Google Maps, which shows its listing fresh from Google (name, phone, rating, reviews) without saving it, and is how you see who a lead saved without a name is), Outreach (Claude-written email plus 3 follow-ups, text, DM, call script and video-audit script), Ads (sample campaigns for them) and Notes. Its Sell section suggests store products from the audit, gives checkout links that tie a purchase to the lead (so it moves to Won automatically), builds a demo AI receptionist from their website with a private link to send them, and has the AI website guide offer (see the ai_guide topic).",
  },
  {
    id: "inbox",
    title: "Inbox (approvals and tasks)",
    keywords: ["inbox", "drafts", "approve", "send", "email", "message", "tasks", "todo", "follow up"],
    text: "Every message an agent or Autopilot writes lands in the Inbox as a draft: tabs Waiting, Sent and Discarded. Open one, edit To, Subject and Message, then Send (from your Gmail, once it's connected: Setup → Send email from your Gmail), Open in my email (your own mail app), Copy, Mark as sent, or Discard. Emails wait here for your approval unless you let agents send by themselves (Email → Settings) or Autopilot auto-send is on; texts, DMs and call scripts always wait. Follow-up emails set to wait for your OK land here too. Tasks (to-dos with due dates) are in the Inbox as well.",
  },
  {
    id: "email",
    title: "Email: your Gmail, replies, follow-ups and newsletters",
    keywords: ["gmail", "send email", "emails", "follow-ups", "follow ups", "sequence", "sequences", "newsletter", "newsletters", "template", "templates", "contacts", "contact list", "unsubscribe", "bounce", "bounced", "opens", "open rate", "clicks", "replies", "who replied", "do not email", "send later", "schedule an email", "signature"],
    text: "Email (in the menu) sends from your own Gmail once it's connected (Setup → Send email from your Gmail, then Email → Connect Gmail). Tabs: Overview (Connect Gmail, Check for replies now, today's sending against the daily limit, 30-day opens, replies, clicks, bounces and unsubscribes), Sent & scheduled (every email and what happened to it: Send now, Change the time, Cancel it, Try again), Replies (people who wrote back: answer here, Done marks one answered; the Email Manager agent can answer them), Follow-ups (a few emails days apart that stop by themselves when someone replies; People adds leads, a list or addresses; each email waits in the Inbox for your OK or goes out by itself), Newsletters (one email to everyone on a list, sent a little at a time within the daily limit; Send a test first), Contacts (lists, Add contacts by pasting or a CSV file, Bring in leads and customers, Do not email), Templates (saved emails with blanks like {{first_name}}) and Settings (name, Send from, signature, counting opens and clicks, daily limit, Let agents send emails by themselves, postal address and unsubscribe link on first emails, Tell another app, Will it land in inboxes?). New email writes one, with files and Send later. The app checks for replies and sends what's due about once a minute while it's open, and every half hour while it's closed once Setup → Keep working while the app is closed is done. Unsubscribes and bounces land on Do not email by themselves.",
  },
  {
    id: "ad_studio",
    title: "Ad Studio (campaigns, art, audio)",
    keywords: ["ads", "ad", "studio", "campaign", "creative", "meta", "google", "facebook", "instagram", "art", "image", "voiceover", "audio"],
    text: "Ads (also called Ad Studio) has three tabs: Ad campaign, Video ad and Motion ad. Ad campaign turns a brief (business, niche, city, website, goal, offer, notes) into a campaign: strategy, three Meta ads with a creative card, a Google search ad with 15 headlines and 4 descriptions (checked against character limits), short-video scripts and landing-page copy. Restyle the creative card and download it as a PNG in three sizes, export a Google Ads Editor CSV, or copy all. With ElevenLabs: Custom AI art paints the card background in the business's brand colours (Image & Video API, Pro plan or above), and the Audio tab records the audio-ad script as an MP3 in the voice you pick. Video ad (the switch at the top, or Make a video ad in a lead's Ads tab): pick a business from the pipeline, tick up to 4 store products in the checklist (the ones that fit what we found come first and are ticked), choose Vertical 9:16 or Square 1:1, narration and web research, then Create video ad. It's a short video for the owner about their own business made only from real data (website check, their website's headline, services, logo, photo and colour, industry facts, web research), written by Claude and narrated by ElevenLabs. Download video saves a video file; Email it to them drafts the email with the private video link in the Inbox; Copy link and Open their page; Facts used and Script show exactly what it says and where each fact came from. You see when they open it.",
  },
  {
    id: "agents",
    title: "Agents (your AI team)",
    keywords: ["agent", "agents", "prospector", "outreach writer", "ad strategist", "chief of staff", "email manager", "goal", "run", "team"],
    text: "Agents (under Advanced): five agents take a goal in plain English and use the CRM's tools: Prospector (finds and saves businesses, and finds their email addresses), Outreach Writer (writes first emails and follow-ups; texts, DMs and call scripts are drafts), Ad Strategist (campaigns), Chief of Staff (reviews the pipeline, replies and plans) and Email Manager (answers replies, runs follow-up sequences, and stops emailing anyone who asks). Pick one, type the goal, and watch each step live; send follow-ups in the same session or stop it. Each Claude run has a spending cap ($3 unless changed). Their emails go out from your Gmail only if Email → Settings → Let agents send emails by themselves is on, within its daily limit and never to anyone on Do not email; otherwise each waits in the Inbox for your OK. They never text or call anyone. Until Claude (or ElevenLabs, if it does the AI work) is connected they follow a fixed script.",
  },
  {
    id: "autopilot",
    title: "Autopilot (runs every day)",
    keywords: ["autopilot", "automatic", "daily", "cron", "auto send", "run now", "cities", "niches", "schedule"],
    text: "Autopilot runs every morning by itself (the first check after 8 in the morning, your time) once Setup → Keep working while the app is closed is done, and whenever you press Run now. It searches the next niche and city in rotation (Cities to prospect, one per line; Niches chips), audits websites, saves businesses above the Minimum score, and for the best few (Personal work per run): builds a demo AI receptionist from their website, writes a personal email and a 3-step follow-up sequence, and builds a sample ad campaign with custom art. It drafts follow-ups on days 3, 7 and 14, nudges unfinished checkouts, onboards new paying clients and can email you a summary. Switches: Autopilot is on, Build a demo AI receptionist, Write the first email and a 3-step follow-up sequence, Build a sample ad campaign, Add custom ad art, Draft follow-ups when they're due, Onboard new paying clients, Send emails without waiting for my approval (email only, needs Gmail connected and your postal address, daily cap), Email me a summary. It looks up email addresses for leads that have none (their website, and the web when Firecrawl is connected). It never calls or texts anyone. The Run log shows every run.",
  },
  {
    id: "store",
    title: "Store & pricing (your public sales page)",
    keywords: ["store", "pricing", "price", "prices", "sales page", "products", "plans", "headline", "currency", "yearly", "sell", "storefront"],
    text: "Money → Store & pricing controls the public store at /store. At the top: the store's link, Store is open and Payments. Folded under Wording, currency and billing: Store is open, Headline (wrap words in *asterisks* to grey them), Subheadline, AI assistant's name, Currency, Offer yearly billing (10 months' price for 12), Waive setup fees on yearly, Say products are built on ElevenLabs, and Extra call minutes price. Prices (folded; tap it to open) lists every plan and product with its monthly price, setup fee, hide switch and the margin at full included usage. Press Save store and prices. Plans: Launch $297/mo + $497 setup, Growth $597 + $997, Scale $1,297 + $1,997; 18 single services from $49 to $397 a month. The AI sales assistant card shows whether the store's voice and chat assistant is live and has Sync prompt and tools.",
  },
  {
    id: "payments",
    title: "Taking payments (Stripe and PayPal)",
    keywords: ["stripe", "paypal", "payments", "checkout", "webhook", "card", "pay", "billing", "connect", "test mode", "live"],
    text: "Setup → Take payments walks through it. Stripe on Vercel needs no keys copied: open Stripe on Vercel's Marketplace, tap Install (it creates a free Stripe test account), then Projects → Connect Project and pick this app, and redeploy (Deployments → ⋯ → Redeploy). Stripe's updates then connect by themselves the next time the app is opened (Money → Store & pricing → Payments shows it, with Reconnect). In test mode the store shows a test-mode banner; Stripe's test card is 4242 4242 4242 4242 with any future date and any three digits. A test purchase shows in Money → Sales with a Test tag, creates no lead, starts no onboarding and is never counted anywhere; Remove test purchases deletes them. To take real money: create a Stripe account at stripe.com and finish its activation, then in Vercel open Integrations → Stripe, choose Import Existing Stripe Account, connect this app and redeploy. PayPal is optional: create a REST app at developer.paypal.com with subscriptions on, add PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET (and PAYPAL_MODE=live when ready) in Vercel, redeploy, then Store & pricing → PayPal → Connect now. Checkout charges the monthly or yearly price plus the setup fee on the first payment. Payments mark orders paid, record renewals, flag failed payments and cancellations, move the lead to Won and start onboarding.",
  },
  {
    id: "sales",
    title: "Sales (orders and revenue)",
    keywords: ["sales", "orders", "revenue", "mrr", "recurring", "churn", "clients", "onboarding", "billing portal", "cancel", "record a sale"],
    text: "Money → Sales shows monthly recurring revenue, money collected this month, lifetime revenue, cancellations and unfinished checkouts, then every order with its payment status and onboarding steps. Per order: Lead, Run onboarding or Retry onboarding, Billing portal (Stripe customers), and Cancel. Record a sale adds an order made outside the store. Onboarding builds the client's AI agent from their website (or promotes their demo), writes their launch campaign with art, adds an onboarding checklist to the Inbox and sends the welcome email.",
  },
  {
    id: "settings",
    title: "Settings (agency profile and connections)",
    keywords: ["settings", "profile", "agency", "name", "address", "booking link", "keys", "connections", "sample data", "voice"],
    text: "Settings holds Your agency: Agency name, Your name (signs messages), Reply-to email, Home city, Website and Phone, plus More about your agency (folded; tap to open): Booking link, Postal address for email footers (needed before Autopilot may send by itself), Core offer, Services, Pricing, Proof and results, Writing voice and Target niches. Press Save. Connections shows how much of Setup is done, with Open Setup. Who does the AI work picks Claude or your ElevenLabs agent for all the writing and the Agents (see that topic). Advanced (folded) holds the copilot (Update copilot), how agents run, where new clients come from, two optional extras (Google Maps in Find clients, and Reddit's official access) with their steps, your data, and Start fresh. Rainmaker has no sample or demo data: the pipeline, inbox and ads start empty. Start fresh deletes every lead with its drafts, tasks, ad campaigns and activity, and their demo receptionists and AI guides in ElevenLabs, after you type DELETE (paying clients, orders and settings stay).",
  },
  {
    id: "ai_brain",
    title: "Who does the AI work: Claude or your ElevenLabs agent",
    keywords: ["who does the ai work", "ai work", "brain", "elevenlabs agent", "instead of claude", "switch", "credits", "out of credits", "credit balance", "claude error", "step in", "take over", "writer", "control", "in charge"],
    text: "Settings → Who does the AI work has two buttons: Claude and Your ElevenLabs agent. Whichever is picked writes the video scripts (faceless, animated and video ads), motion-ad storyboards, outreach emails and follow-ups, ad campaigns and Reddit replies, and runs the four Agents (Prospector, Outreach, Ads, Ops) and the daily Autopilot. The first time you pick Your ElevenLabs agent, Rainmaker sets up two private helpers in your ElevenLabs account, Rainmaker Writer and Rainmaker Team (up to a minute), and the work then comes out of your ElevenLabs credits instead of Claude's. While it's on, Claude's web research is off: Find clients uses the free sources, video ads skip web research and the agents don't search the web. An agent run pauses after about 4½ minutes; send a follow-up to carry on. Press Claude to switch back any time. With Claude picked, your ElevenLabs agent also steps in by itself when Claude can't work at all: out of credits, over its spending limit, or its key refused. It does that job and the next ones on your ElevenLabs credits, a line across the top says so, and Claude takes the work back once it can; Check Claude again in the same card asks it at once. The switch Let my ElevenLabs agent step in when Claude can't work turns this off. It never goes the other way: with your ElevenLabs agent picked, Claude isn't used for writing.",
  },
  {
    id: "keys",
    title: "Setup: what's connected, and how to connect the rest",
    keywords: ["key", "keys", "api", "environment", "env", "connect", "connected", "setup", "set up", "anthropic", "claude", "elevenlabs", "voice", "google", "google cloud", "client id", "database", "password", "cron", "schedule", "site url", "firecrawl"],
    text: "Setup lists what Rainmaker is connected to and gives plain steps for the rest, each with Open and Copy buttons. Open it from Today's Finish setting up list, More → Finish setting up on a phone, the setup status at the bottom of the sidebar on a computer, or Settings → Connections → Open Setup. Items: your agency details, a password on the app, a database for your data, Claude (AI writing, research and agents), ElevenLabs (voices: the store's sales assistant, this copilot's voice, demo receptionists, voiceovers and ad art), Take payments (Stripe through Vercel's Marketplace, no keys to copy), Keep working while the app is closed (optional: a free cron-job.org account calls a private address Setup gives you every 30 minutes, so scheduled emails go out, replies come in and Autopilot runs each morning with the app closed) and Send email from your Gmail (a one-time Google set-up, about 10 minutes: turn on the Gmail API, make a Personal-use client of the type Web application, paste the address Setup shows, then add its Client ID and Client secret in Vercel; then Email → Connect Gmail). Most steps add one setting in the app's Vercel settings and then redeploy (Deployments → ⋯ → Redeploy); Setup shows the exact name to enter with a Copy button. Optional items can be skipped. Google Maps in Find clients, Reddit's official access and Firecrawl (finds more email addresses and reads the web) are in Settings → Advanced.",
  },
  {
    id: "playbooks",
    title: "Playbooks",
    keywords: ["playbook", "playbooks", "learn", "how to get clients", "referrals", "cold email", "tips"],
    text: "Playbooks lists 14 client-finding plays: 13 from agency surveys and practitioner reports (referral engine, gap-first cold email, free sample ads and more) and the AI website guide free trial from your own playbook, niche cheat sheets and common GoHighLevel complaints next to what Rainmaker does instead. Research claims link to their source, and each play links to the screen that does it.",
  },
  {
    id: "install",
    title: "Install on a phone",
    keywords: ["phone", "android", "install", "app", "mobile", "pwa", "home screen"],
    text: "Open the hosted app in Chrome on Android, sign in, then tap Install in the top bar or Chrome's menu > Install app. On phones the screens are Today, Find, Pipeline, Inbox and More at the bottom; the copilot is the round button at the top right, and Ask Rainmaker on Today. More holds Email, Ads, Faceless videos, Autopilot, Money, HQ in 3D, Settings, Finish setting up (while something isn't connected) and, under Advanced, Agents and Playbooks.",
  },
  {
    id: "compliance",
    title: "Rules Rainmaker follows",
    keywords: ["consent", "law", "legal", "compliance", "spam", "can-spam", "tcpa", "casl", "opt out", "voice clone", "disclosure"],
    text: "Commercial email must include your postal address and a way to unsubscribe (CAN-SPAM in the US, CASL in Canada): Rainmaker adds both to first emails and every newsletter (Email → Settings), unsubscribes take effect at once with one click, and nobody on Do not email is emailed again; Autopilot's auto-send refuses emails without them. No automated calls or texts to people who haven't opted in (TCPA, CASL), so Autopilot only emails. Voice clones need the written consent of the person whose voice it is. AI receptionists and assistants say they're AI when asked; AI website guides introduce themselves as an AI. The store sells your agency's services, not ElevenLabs credits, and never uses ElevenLabs as your brand.",
  },
  {
    id: "motion_ads",
    title: "Motion ads (motion graphics made in code)",
    keywords: ["motion", "motion ad", "motion graphics", "animated", "animation", "three.js", "4k", "storyboard", "morph", "render", "mp4", "sound design", "music", "whoosh"],
    text: "Ads → Motion ad makes a motion-graphics ad, made in code, for a business to run on Reels, TikTok, Shorts or YouTube. 1 Assets: pick a pipeline business (or type a name and website), goal, offer, audience, call-to-action line, true things to include and a format (9:16, 1:1, 16:9), then Gather assets and write the storyboard. Their logo, photos and brand colour come from their website; upload more photos (1,500 px+ on the short side for 4K; badges say 4K ready, HD or Low-res), replace the logo (PNG, JPEG, WebP, SVG) and set brand and accent colours. 2 Storyboard: numbered shots with a still, headline, line under it, voiceover line and direction, plus shape, fill (colour, logo or photo by number), size, seconds, camera (push, pull, tilt, orbit), accent and sound effects. Reorder, duplicate, delete, add, Ask Claude for a change, then Approve storyboard. 3 Animate, sound and render: Three.js animates it (every shot morphs into the next, no cross dissolves, centred action, moving background, words sliding up from a mask). Sound: effects made in code, music made in code or their own track, and an ElevenLabs voiceover the music ducks under. Render 1080p MP4 or 4K MP4 draws every frame on the device. Numbers come only from the brief and their data.",
  },
  {
    id: "faceless_videos",
    title: "Faceless videos for YouTube",
    keywords: ["faceless", "youtube", "shorts", "channel", "model a video", "transcript", "script", "voiceover", "b-roll", "stock photos", "pexels", "week of videos"],
    text: "Faceless videos makes YouTube videos with a voice over pictures, modelled on a video that's working. Formats to model → Study a video that's working: paste its YouTube link (the title fills in), its transcript (on a computer: …more, then Show transcript; timestamps are removed) or notes on what you noticed, then Study this video. Claude saves its format: hook, structure, pacing, what keeps people watching, title formula, visual and voice style, and what to avoid. It keeps the pattern and a fingerprint, never the transcript. Videos → New video: pick the format, a subject (or Suggest subjects), Short (vertical, about a minute) or Long (horizontal, about 8 minutes), pictures (Animated clips from Grok, AI images from ElevenLabs, free stock photos from Pexels, or bold text), the voice and soft music, then Write the script, or Write a week for 7 different videos. Scripts are original: any 6 words in a row that match the model video are flagged, and Reword them fixes it. In a video: Make voice and pictures, edit any line (its voice is remade), play the preview with captions, then Post to YouTube (with your channel connected) or Save the video (MP4, made on the device). Daily video makes one for you every morning. YouTube doesn't pay mass-produced or repetitive channels, so each video needs its own subject and angle.",
  },
  {
    id: "youtube_post",
    title: "Posting videos to YouTube",
    keywords: ["post to youtube", "upload", "youtube channel", "connect youtube", "publish", "public", "unlisted", "private", "made for kids", "ai scenes", "post it again", "daily allowance", "disconnect youtube"],
    text: "Finished Faceless videos can go to your YouTube channel straight from Rainmaker. It's free and needs a one-time Google setup of about 10 minutes: Settings → Advanced → Post videos to YouTube lists the steps (switch on YouTube Data API v3 in Google Cloud and add the two Google keys to the app; the same keys serve Gmail, so with Gmail connected only the first step is left). Then Faceless videos → Videos → YouTube → Connect YouTube: sign in with the Google account that owns the channel, tick every box and tap Allow. The channel has to be on the same Google account that made the keys. In a finished video, the YouTube box under the preview has Post to YouTube: the video is made on the device and sent up in pieces, so keep the screen open (Cancel stops it; if the last piece had already gone, it says the video is up), then the box reads Posted with a link. A clip the phone couldn't read is said before anything is sent. The title, description and tags at the bottom of the page go with it. Who can see it, and what YouTube is told has Public (the start), Unlisted or Private, Made for kids, and Has realistic AI scenes; the first two are kept for every post, and the same choices are in the YouTube card. Post it again sends a second copy and asks first. YouTube allows about 100 uploads a day; if it says the daily allowance is used up, post tomorrow. If it says YouTube needs connecting again, tap Connect YouTube again. Disconnect is in the YouTube card; videos already posted stay up. Post it by hand instead keeps the old way: Save the video, then copy the title, description and tags.",
  },
  {
    id: "daily_videos",
    title: "Daily videos (one made every morning)",
    keywords: ["daily video", "daily videos", "every day", "every morning", "automatic videos", "post today's video", "waiting for your ok", "make one now", "one a day", "auto post", "autopost", "schedule videos"],
    text: "Faceless videos → Videos → Daily video. Switch on Make one every day and each morning from 5:00, your time, Rainmaker picks a new subject, writes an original script and makes the voice and the clips or pictures: one Short a day. Nothing is posted by itself. The finished video waits under Waiting for your OK and Today shows Post today's video: one tap on that line, or on Post in the card, sends it to YouTube as it is (with YouTube connected; otherwise it reads Ready to save). Tap its name to watch it first. What it's made with sets the format to follow, what your channel is about (every subject fits it and none is repeated), the pictures (Animated, AI images, Stock photos or Bold text), the animation style, the voice and soft music. Animated clips come to about US$1.70 a day from your xAI account, about US$50 a month; the card shows the figure. Make one now makes one straight away. What keeps the bill and the storage in check: one a day; at most 3 wait at a time and while they wait no new one is made, so it stops when you stop posting; each video keeps the usual clip limit (US$5 a Short); 2 days after a daily video is posted its voice and clips are cleared (it stays on YouTube and its script stays here). Switching off also stops the one being made. If something stops it (Grok out of credits, a scene the safety filter refused), the card and Today say what, and Open it then Make the rest finishes it. With the app closed it's made only once Setup → Keep working while the app is closed is done; until then it's made when you open Rainmaker.",
  },
  {
    id: "animated_videos",
    title: "Animated Faceless videos (Grok clips)",
    keywords: ["animated", "animation", "cartoon", "anime", "claymation", "3d animation", "grok", "xai", "clips", "moving video", "clip limit", "spending limit", "delete the clips"],
    text: "In Faceless videos → New video, Pictures → Animated gives every scene a moving clip made by xAI's Grok Imagine instead of a still picture. Pick an Animation style (Cartoon, Anime, 3D animation, Claymation, Storybook, Comic book or Lifelike); Claude writes the script with a cast and a world in that style that every clip shares, shown in the video as Characters and world (editable; changes apply to clips made after). In the video, Make voice and clips makes the voice first, then starts every clip at once at Grok: a minute or two, keep the screen open. Each clip is as long as its scene's narration, Grok's own sound is left out, and the preview and the saved MP4 play the clips under the captions. It's paid by the second from the xAI account: US$0.03 a second at 720p, about US$1.80 for a one-minute Short and US$14 for an 8-minute video; the form and the editor show the price first and what each video has cost. A clip started before the screen closed is collected later and never paid twice. One video's clips stop at US$5 for a Short or US$30 for a long video; to raise it, add XAI_VIDEO_BUDGET in the app's Vercel settings (the most one video may cost, in US dollars), then redeploy. Clips are kept in the database (300 MB in all): Delete the clips frees a posted video's space. To connect Grok: Settings → Advanced → Animated Faceless videos (an xAI key from console.x.ai, with credits added under Billing).",
  },
  {
    id: "trading_lab",
    title: "Trading lab (test trading rules, pretend money only)",
    keywords: ["trading", "trade", "lab", "bot", "stocks", "etf", "alpaca", "tiingo", "paper", "backtest", "portfolio", "core", "funnel", "repick", "locked test", "fingerprint", "house rules"],
    text: "Trading lab (More → Trading lab on a phone, the sidebar on a computer) follows the ALPHA guide one step at a time, with pretend money only. Its tabs are the guide's phases. Architecture: the House rules, Prices and your paper account (Tiingo or Alpaca, guide topic trading_practice; keys go into your hosting's settings, never into a chat) and Settings (tickers, growth and safe funds, starting money, training days, locked test days, costs). Logic: Prices (Download prices), then Asset study, which shows the funds that keep going after a new high, the ones that snap back after a sharp drop, each fund's trend gap, and a map of how closely they move together. Proof: Honesty checks on the backtest, The Core (a growth fund while it's above its 200-day average, a safe fund while it isn't), Short-term ideas: the funnel (a Dip Buy and a Breakout through six gates), The portfolio (the Core plus up to three ideas) and Quarterly repick. Harness: the paper bot (guide topic trading_bot). Run the remaining steps runs the research steps in order. Every step shows a tick or a cross for its own check and a fingerprint, and says when it's out of date. The locked test days are used once for each strategy, and the ledger at the bottom of Proof lists every use. Nothing here can trade real money: the app has no real-money address in it and refuses a real-money account's keys. The copilot reads all of it (every step's results, the ledger and the paper bot) and explains it; it can't run a step, change a setting or press the bot's buttons.",
  },
  {
    id: "trading_bot",
    title: "Trading lab: the paper bot, its safety limits and alerts",
    keywords: ["bot", "paper bot", "trading bot", "harness", "evening run", "morning check", "dry run", "safety limit", "pause the bot", "resume the bot", "sell everything", "stop order", "telegram", "botfather", "paper account"],
    text: "Trading lab → Harness is the paper bot. It trades the portfolio the Proof tab tested, with pretend money, on the practice account built into the app or an Alpaca paper account (topic trading_practice). The paper bot card shows the lineup, The bot's own checks (its orders must match the backtest's on the last 60 evenings, no order can be sent twice, shares are whole) and Start the bot, which works only once those checks and Try each limit have passed. The evening run, from 7:00 PM New York time, checks the account against the bot's books, gets the day's prices and sends the orders for the next open. The morning check, from 9:35 AM, puts a stop order under each new short-term buy. The card shows Holding now, Orders for the open, the last runs and what the account has been worth. Dry run shows what it would do and sends nothing. Safety limits: Pause holds new short-term buys and new borrowing (the Core still switches, and sells and stops still work), Resume lifts it, Sell everything sells at the next open. A fall of 3% in a day holds new short-term buys that night; 5% pauses the bot until you resume it; a fall deeper than the backtest's worst stops borrowing. If the account and the bot's books differ, the bot stops and shows how. Schedule and alerts shows the run times in your own time, whether the background checks arrive (Setup → Keep working while the app is closed), Alerts on Telegram (make a bot with BotFather, save its token in your hosting's settings, then Get a code and Connect) and What the bot has done. The copilot reads all of it and can't press anything here.",
  },
  {
    id: "trading_practice",
    title: "Trading lab from Canada: Tiingo and the practice account",
    keywords: ["canada", "canadian", "tiingo", "practice account", "not available in my country", "my country", "price source", "where prices come from", "start the practice account over", "alpaca canada"],
    text: "Alpaca doesn't open accounts in Canada, and the Trading lab doesn't need it. Connect Tiingo instead: a free account, no card, open to any country. Its API token goes into your hosting's settings as TIINGO_API_KEY; the steps are on the Trading lab's Architecture tab under Prices and your paper account, and in Settings → Advanced. Tiingo gives the research its daily prices and runs the practice account built into the app: pretend money, filled at Tiingo's real prices minute by minute (an order for the open at the first minute's price, a stop order at the first minute that reaches it), with your cost on every buy and sell and your interest on borrowed money; dividends are paid in and splits change the share count. The bot uses it whenever Alpaca's keys aren't saved. Harness → The practice account shows what it's worth, what it noted and any trouble reaching Tiingo, and Start the practice account over (with the bot off) empties it and opens it again with your starting money. Tiingo's free plan allows 50 requests an hour and 1,000 a day, and a price download uses one per fund. Its prices are for your own use only.",
  },
  {
    id: "hq_3d",
    title: "HQ in 3D (live 3D dashboard)",
    keywords: ["hq", "3d", "dashboard", "world", "isometric", "visitors", "live", "revenue today", "orders today", "vans", "stations"],
    text: "HQ in 3D (its own entry in More on a phone and in the sidebar on a computer, and a tab in Money) shows the business as a live 3D scene, full screen, with a Rainmaker button to come back. The top bar has revenue collected today, orders today and visitors on the store now, each compared with this time yesterday, and a ticker of recent activity. The building is the agency; each service on sale has its own station (the ones that have sold come first, up to eight); the onboarding bay holds paying clients whose setup checklist isn't finished; two vans carry the next two setups; one figure walks in for every few visitors on the store. Click or tap anything, or its name tag, for its own numbers: sold today, revenue today, monthly recurring, active clients and an hour-by-hour trend. A new order makes the cloud rain and lights up that service's station. Drag to turn, scroll or pinch to zoom, Reset view to go back. Every number is real: orders and payments from Sales, onboarding steps, the activity log, and an anonymous count of store visits (no cookies; skipped for browsers that ask not to be tracked). It refreshes every 20 seconds while it's on screen. A new business shows zeros: nothing is estimated. While nobody is paying and neither Stripe nor PayPal is connected it says \"Payments aren't connected yet\" with a Set up button that opens Setup → Take payments (and \"Payments are in test mode\" with Go live in test mode); a sale recorded by hand in Sales counts too.",
  },
  {
    id: "reddit",
    title: "Reddit buyers",
    keywords: ["reddit", "subreddit", "buyers", "intent", "recommendations", "alternative to", "looking for", "burned", "hand raisers"],
    text: "Find clients → Reddit buyers finds people who just asked on Reddit for what you sell. Set the subreddits to watch (your buyers' subs and your cities'), what you sell as people say it, and competitors people leave or compare, then Scan now. It reads each subreddit's newest posts and keeps the fresh ones (up to 4 hours old by default) that say \"recommendations for\", \"alternative to\", \"looking for a good\", \"got burned by\" or \"has anyone used\" about your services or competitors, scored for buying intent (urgent and budget mentions count extra). With Claude it reads the best posts and drops the ones that aren't real requests. Each post: Open post, Draft a reply (helpful, discloses that you run an agency; copy it and post it yourself), Save as lead (if the post names their business or website, that business is checked for its public contact details), and Draft the email (only to an address they or their business published; it lands in the Inbox). Rainmaker never tries to identify anonymous posters. Tick Scan every morning with Autopilot to have it checked daily (it looks back 12 hours). If Reddit starts blocking the public feed, Reddit's official access keeps it working: Settings → Advanced shows the steps.",
  },
  {
    id: "ai_guide",
    title: "AI website guide offer",
    keywords: ["ai guide", "website guide", "guide", "chat widget", "voice widget", "website chat", "knowledge base", "trial", "demo page", "five questions", "retainer"],
    text: "A chat and voice guide on a business's website that answers visitors from their own site and passes the business every lead. It lives in a lead's Overview, section AI website guide, in six steps. 1 Is it worth it: enter Website visitors a month (from Semrush, Similarweb or their Google Analytics) and One lead is worth; it shows chats (5% of visitors), new leads (2.5%), their value and what to charge ($300 to $4,000+ a month, plus a setup fee for big sites). Need-to-have businesses (HVAC, plumbing, roofing, auto repair) convert best; want-to-have ones (med spas, salons) least. 2 Build AI guide reads their site (services, pricing, FAQs, booking, contact) and builds the guide in ElevenLabs plus a private demo page, a one-page copy of their site with the guide above the fold and \"Click here for a quick answer\" with a waving hand; buttons Open demo, Print with link and Share. If the site blocks automated reading, use Paste details instead. 3 Five questions to ask it in front of the owner: Test all asks each one and flags weak answers; Edit changes them; Copy prompt for ChatGPT. 4 Write the pitch drafts an email, a text and a cold call script in the Inbox. 5 Free trial on their website: enter their domain and length, Start trial, then send them the two lines of embed code. 6 Monthly upkeep: Load report shows conversations, captured leads and unanswered questions; add answers or Teach it something new. The guide always says it's an AI.",
  },
  {
    id: "copilot",
    title: "What the copilot can do",
    keywords: ["copilot", "assistant", "you", "voice", "talk", "help me", "can you"],
    text: "The copilot can open any screen, read what's on it, click buttons, fill in fields and point at things, and it can search for businesses, save leads, update leads, draft messages and cold call scripts, write ad campaigns, create tasks, research the web, start agent runs, send and schedule emails from your Gmail (after you say yes), check and answer replies, set up follow-ups and newsletters, find a business's email address, run the AI website guide offer (size it, build it, test it, pitch it, start the trial and report on it), and tell you everything in the Trading lab and its paper bot (it only reads there: it can't press anything). It asks before anything that sends, deletes, cancels or spends money. Open it with Ask Rainmaker (on Today and at the top of the sidebar), the round button at the top right on a phone, or Ctrl+K (Cmd+K on a Mac); talk with the mic or type.",
  },
];

export function guideTopicIds(): string[] {
  return GUIDE.map((t) => t.id);
}

/** Best guide entries for a question or topic id. */
export function searchGuide(query: string, max = 2): GuideTopic[] {
  const q = query.toLowerCase().trim();
  const exact = GUIDE.find((t) => t.id === q.replace(/\s+/g, "_"));
  if (exact) return [exact];
  const words = q.split(/[^a-z0-9+]+/).filter((w) => w.length > 2);
  const scored = GUIDE.map((t) => {
    let s = 0;
    for (const k of t.keywords) if (q.includes(k)) s += k.includes(" ") ? 3 : 2;
    for (const w of words) if (t.title.toLowerCase().includes(w)) s += 1;
    return { t, s };
  })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
  return scored.slice(0, max).map((x) => x.t);
}
