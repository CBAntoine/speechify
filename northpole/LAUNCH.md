# North Pole Calling: where and how to sell it

Written 10 December 2026, with 15 sleeps to go. Prices are in CAD unless noted. Research sources are linked inline.

## The short version

- **Sell it yourself, on your own website, to parents.** The site in this folder is the shop: Stripe Checkout, a pass that works in the browser, and Santa on ElevenLabs. It can be live in a day.
- **Don't use Etsy or the app stores this year.**
  - Etsy doesn't allow services that aren't a physical item or an emailed file, so a live call breaks its rules.
  - Apple's Kids Category bans sending children's data to third parties, which a voice AI has to do.
  - Google Play makes new developers run 14 days of closed testing first.
  - Both stores would also take a 15–30% cut.
- **Find buyers** in three ways:
  - paid social ads to **adults** (Meta, TikTok)
  - parent communities and parent creators, using test codes and promotion codes
  - a few quick business deals: radio stations, employers, daycares and realtors who buy calls in bulk as gifts
- **Clear three blockers first.** They are below, and none of them is code.

## 1. Blockers to clear before you take money

1. **ElevenLabs written approval.** The ElevenLabs [Prohibited Use Policy](https://elevenlabs.io/use-policy) (§1, 9 Oct 2026) says *"Apps, products, or experiences directed at individuals under 18 are prohibited unless we have assessed and approved them in writing."* Email ElevenLabs support and sales today. Use the subject "Approval request: parent-booked AI Santa call for children" and include:
   - **Who books and pays:** only parents. The card payment is the parent's consent, the same method COPPA accepts (§312.5(b)(2)(ii)).
   - **What is stored:** no audio. Transcripts are deleted after 7 days. The notebook stays on the parent's device. Nothing is used for training.
   - **Safety:**
     - moderation plus a custom guardrail that checks every reply before it's spoken
     - 10 passing scenario tests: grief, secrets, jailbreak, personal info, gift promises and more
     - a parent who stays nearby with an end-call button, and a 5-minute cap
   - **AI disclosure** is made to the parent before purchase and on every page.
   - **Your plan:** you're upgrading to Pro or Scale, and you'll sign the [DPA](https://elevenlabs.io/dpa).

   Ask whether they can fast-track it for the season. If you don't have approval by **15 December**, use the fallback in section 7.
2. **The name.** `northpolecalling.com` redirects to `santa.northpolecalling.ca`, a live pilot of an AI Santa phone line called "North Pole Calling". It offers free calls up to 1:45 and CA$5 calls up to 5 minutes.
   - **If that pilot is yours,** good: this app can replace or sit beside it.
   - **If it isn't,** rename before you spend on ads. Strong options that read well in English and French:
     - **Sleigh Bell Line**
     - **Peppermint Post Calls**
     - **Kindness Book Calls**
     - **Hello from the North Pole**

     Search [CIPO](https://ised-isde.canada.ca/cipo/trademark-search/srch) and Google first. The brand only appears in the header, footer, metadata and legal pages, plus `NEXT_PUBLIC_BUSINESS_NAME`.
   - Don't use "PNP", "Portable North Pole" or anything like their look. UGroupMedia owns those marks.
3. **Capacity and plan.**
   - The workspace is on **Creator**: 275 included minutes and 10 calls at once, with about 7,000 credits left until it renews around 22 December. That's roughly 50–60 calls.
   - Move to **Pro** (US$99/month: about 1,238 minutes and 20 calls at once, or up to 3× that in "burst" at US$0.16/min). That handles about 240 five-minute calls an hour, or about 720 with burst.
   - Go to **Scale** (US$299) if ads take off.
   - Commercial use on a free plan is banned (§12).
   - Set a usage alert in the dashboard.

Also before launch, though they won't stop you:

- **Have a lawyer read `/privacy` and `/terms`.** They are drafts written to cover COPPA (US), PIPEDA, the OPC's draft Children's Privacy Code, and Quebec's Law 25 and Consumer Protection Act. A one-hour flat-fee review is enough.
- **GST/HST.** Registering is required once you pass CA$30,000 in four quarters, and optional before that. Registering lets you claim back the GST on your costs. If you register, turn on Stripe Tax and set `STRIPE_AUTOMATIC_TAX=1`. US sales of a digital service usually owe no state sales tax at this size, but check with an accountant.
- **Business basics:** a support email you answer daily, your business name and address in the privacy policy (COPPA requires them), and Stripe in live mode.

## 2. The offer

| Product | Price | Notes |
| --- | --- | --- |
| **One Santa call** | **CA$14.99** | 5 minutes, personalised from the notebook. The main product. |
| **Family pack: 3 calls** | **CA$29.99** | For siblings, or a call now and one on Christmas Eve. Highlight it as the best value. |
| *Later: Santa calls your phone* | ~CA$19.99 | Santa rings a real phone at a time the parent picks. Needs Twilio plus ElevenLabs outbound calling. Build it for next season, not now. |

How that compares with the market (checked 10 Dec 2026):

- **Cheap AI calls:**
  - the santa.northpolecalling.ca pilot: CA$5
  - "Santa Call": US$9.99
  - Santa Hotline iOS app: US$4.99 a call
- **Live actors:** JingleRing about US$25, Chit Chat with Santa US$35–39, a Groupon live AI video call CA$39.69.
- **Portable North Pole** sells Magic Pass credits, sold on Etsy at US$24.99.
- **Free:**
  - ElevenLabs' own 2024 talktosanta.io and ChatGPT's 2024 Santa voice. Neither came back for 2025 as far as I could find.
  - Tavus's Santa offered 3 free minutes a day in 2025.

CA$14.99 sits between the cheap AI calls and the live actors. Justify it with what the others don't do:

- **Santa knows your child:** their name, the proud moment and a real adventure.
- **It's bilingual,** English and French, which matters for Quebec and French schools.
- **It's built for parents first:** no account, no audio kept, an end button, a 5-minute cap and clear AI disclosure.

**Launch offer:** a promotion code such as `SLEIGHBELL` for CA$3 off until 16 December, made in Stripe. Use per-creator codes so you can see who sells.

**Unit economics, one 5-minute call:**

- ElevenLabs: about US$0.40 at plan rates, US$0.80 if it runs as burst
- Claude Haiku tokens: a few cents
- Stripe: about CA$0.73 on CA$14.99
- Total: **about CA$1.40 a call, roughly 90% gross margin** before ads

Ads will be the biggest cost. Keep cost per purchase under about CA$7 to stay comfortably profitable.

## 3. Where to sell: ranked for the next 14 days

### A. Your own site (the main checkout)

Deploy this app to Vercel (see README), on your domain, with Stripe live. Every channel below sends people here. Etsy, Shopify and the app stores aren't needed.

### B. Paid social, aimed at parents (biggest volume)

- **Meta (Facebook + Instagram):**
  - **Audience:** adults 25–45, in Canada first, then the US. Use broad targeting and let Advantage+ find parents. If parent-based targeting isn't offered in 2026, that's fine.
  - **Budget:** CA$30–50 a day from launch, then shift money to the best ad after 3 days.
- **TikTok:**
  - The [youth-safety policy](https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-youth-safety) allows ads for kid-appeal products only if they're **restricted to 18+** and *"do not use particularly childish creative approaches."*
  - Speak to the parent ("I booked my 5-year-old a call from Santa…"), not to the child.
- **Creative that works:**
  - the parent's reaction while the child talks to Santa (film the parent, and only show a child with the parent's written OK)
  - a phone screen showing "Santa is listening…"
  - Santa saying the child's proud moment back
  - the 30-second sample in `public/sample.mp3`
- **Quebec:** the Consumer Protection Act s.248 bans ads aimed at under-13s. Keep every ad and post addressed to parents, never "kids, call Santa!".

### C. Parent communities and creators (cheap, fast, trusted)

- **Local parent Facebook groups and community pages** (city mom groups, neighbourhood groups, school parent groups). Read each group's rules. Many allow a "small business Saturday" post or ask you to message the admin. Offer the admin a free family pack for their own kids, and post the reaction story, not an ad.
- **Parent creators and mom bloggers** (micro, 5k–50k followers, in your city and in Quebec for French):
  1. Give each one the test code, or better, a Stripe promotion code just for them.
  2. Ask for an honest story post.
  3. Pay a flat fee or a commission such as CA$3 per sale.
  - They must label it as an ad (#ad or "paid partnership").
- **Reddit** (r/Parenting, city subreddits): only where self-promotion is allowed, and as a real person. A post like "I built a Santa call for my kids, here's what I learned" works better than an ad.
- **Your own network:** send the sample to friends with kids today, and ask the ones who loved it to share with a referral code.

### D. Bulk and business deals (bigger tickets, one conversation each)

Sell these as **gift codes** in packs:

- Create a 100%-off Stripe promotion code limited to N uses, or a dedicated `NORTHPOLE_TEST_CODE`-style code per partner.
- Price the pack as calls × a discounted rate, for example 25 calls at CA$10 each.
- Invoice through Stripe.

| Buyer | Pitch | How to reach them |
| --- | --- | --- |
| **Local radio stations** (CJAD and other morning shows have run Santa call-ins) | "A sponsored Santa hotline for your listeners." | Email the morning-show producer and sales. Offer a sponsor slot ("brought to you by…"). |
| **Employers** (HR, holiday party organisers) | "A Santa call for every employee's kids." Cisco and others have bought this kind of perk. | LinkedIn messages to HR and people-ops at local companies (50–500 staff). |
| **Realtors, dentists, insurance brokers** | "Gift a Santa call to your client families." Realtors already run free Santa-photo events. | Email or DM a dozen local realtors with a ready-made gift card PDF. |
| **Daycares, preschools, PTAs** | "Fundraiser: families buy calls through your code, and the school keeps CA$3 each." | Call the director or the PTA chair. Keep it parent-facing: the school emails the parents, never the children. |
| **Group-deal sites** (Groupon, local deal sites) | A Santa call already sells there at CA$39.69 (live video). | Apply now, but approval may take longer than the season. Treat it as a stretch. |

### Not this year

- **Etsy:** the services policy says *"services are not allowed… only services that produce a new tangible item."* A next-season option would be an emailed personalised Santa voicemail MP3, which is allowed if delivered as a file and labelled as AI.
- **App Store and Google Play:** the reasons are in "The short version". Revisit for 2027, if ever.
- **Ads aimed at children,** or kids' YouTube and kids' sections. These are against platform rules and Quebec law.

## 4. Why parents will trust it (put this everywhere)

- "Santa is an AI voice. We tell you, not your child: you decide how magical to keep it." This is the "How does Santa answer 'are you real?'" setting in the notebook.
- "No account. The notebook stays on your phone. No audio is kept. Transcripts are deleted after 7 days."
- "You stay nearby and can end the call any time."
- "Santa never promises presents and never asks for your address, school or last name."
- "Made in Canada, in English and French."

## 5. Launch calendar

Christmas is a Friday this year.

| Day | Do |
| --- | --- |
| **Thu 10 Dec** | Email ElevenLabs for approval. Settle the name. Upgrade to Pro. Open Stripe (live). Buy the domain. |
| **Fri 11** | Deploy to Vercel with live keys. Do a full test purchase with a real card, then refund it. Make 3–5 real calls with the test code (your kids, nieces and nephews, friends). Fix anything that feels off in Santa's prompt and run the 10 tests again. |
| **Sat 12 – Sun 13** | A friends-and-family beta of 10–20 free calls with the test code. Collect 3 written testimonials and 1–2 parent-reaction videos, with written permission. Book a lawyer review of the legal pages. |
| **Mon 14** | **Launch** (if approved). Start Meta and TikTok ads at CA$30–50/day. Post in 5–10 local parent groups. Send codes to 10 parent creators. |
| **Tue 15** | Deadline for ElevenLabs approval. Without it, switch to the fallback (section 7). Send business pitches: 10 realtors, 5 HR contacts, 3 radio stations, 5 daycares. |
| **Wed 16** | Look at the numbers: cost per purchase, conversion on the notebook page, refunds. Turn off losing ads and double the winner. The launch code ends. |
| **Thu 17 – Sun 20** | Peak buying weekend. Post a new reaction video each day. Follow up on business pitches. Answer support email twice a day. Watch concurrency at the 6–8 pm peak and move to Scale if calls queue. |
| **Mon 21 – Wed 23** | Run "Last calls before the sleigh leaves" messaging, and push the family pack ("one now, one on Christmas Eve"). |
| **Thu 24, Christmas Eve** | Expect peak demand from 4 to 8 pm local time. Santa already knows to say the sleigh is being loaded and to send kids to bed early. Have someone watching support. |
| **Fri 25 – Thu 31** | Calls still work: Santa is resting, asks about the best part of the day and never asks about presents. Then wind down ads. Refund unused calls on request (per the terms). |

## 6. After Christmas

- **Read the numbers:** calls per pass, drop rate, the safety flags from the ElevenLabs analysis (`safety_concern`), and refunds. Read a sample of transcripts, within the 7 days they exist, to improve Santa.
- **Collect emails, with consent,** at checkout for "Tell me when Santa's line opens next year". Stripe can collect this. Keep it to the parent's email and nothing about the child.
- **Next season's roadmap:**
  1. "Santa calls your phone" (Twilio + ElevenLabs outbound) at about CA$19.99.
  2. A recorded keepsake MP3 for the parent: opt-in, deleted after 30 days.
  3. Easter Bunny and Tooth Fairy lines on the same engine.
  4. A white-label version for malls and radio.
- **Start ElevenLabs' Enterprise conversation early** if you want Zero Retention Mode and higher concurrency.

## 7. Fallback if ElevenLabs approval doesn't come in time

Don't sell live calls to children without it. Two lawful ways to still make something this season:

1. **A parent-only "Santa voicemail" MP3.** The parent fills in the notebook, and you generate a 60–90 second personalised message from Santa with ElevenLabs text-to-speech. The parent downloads it and plays it for the child. The product is for the parent, and no child talks to an AI. Ask ElevenLabs to confirm that this is fine under their policy. This could also go on Etsy, as a file delivered with an AI label.
2. **A different voice provider whose terms allow child-directed use with parental consent.** Check its terms first, and expect some rework: the call screen uses the ElevenLabs SDK.

## 8. Compliance checklist (the product already does the ✅ items)

- ✅ Only a parent books and pays (card payment counts as verifiable parental consent under COPPA §312.5(b)(2)(ii)).
- ✅ The parent ticks a guardian box confirming 18+, that Santa is AI, the terms and privacy policy, no audio kept, and transcripts deleted in 7 days.
- ✅ AI disclosure: on the home page, in the FAQ, on the call screen ("AI Santa · Story call") and in the footer.
- ✅ Data minimisation:
  - only a nickname (no last name)
  - the notebook stays on the device and is deleted after 30 days
  - no audio is kept; transcripts last 7 days
  - no ads or trackers, and no training
- ✅ Written retention periods in the privacy policy (COPPA §312.10).
- ✅ A parent can end the call at any moment, and there is a hard 5-minute cap.
- ✅ Santa never asks for personal info, never promises gifts, and steers anything unsafe to "find a grown-up". This is tested.
- ✅ Original and public-domain lore only, with no trademarked characters.
- ⬜ ElevenLabs written approval (§1 of their policy).
- ✅ The agent's privacy settings match the promises: audio saving is off, transcripts are kept 7 days, and calls need a server-minted token (auth on).
- ⬜ Sign the ElevenLabs DPA.
- ⬜ Business identity and contact address in the privacy policy.
- ⬜ A written security program (COPPA §312.8). A one-page document is fine: who has keys, 2FA on Stripe/ElevenLabs/Vercel, and what you do in a breach.
- ⬜ A lawyer's review of `/privacy` and `/terms`.
- ⬜ French versions of the legal pages if you market in Quebec (the Charter of the French Language).
