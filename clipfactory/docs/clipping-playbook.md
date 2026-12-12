# The clipping playbook

How the top clipping tools work, how clippers actually get paid, the rules that end clipping incomes, and the workflow top earners follow. Each step is mapped to what Clip Factory automates.

Researched on 24 November 2026. The tool comparison is mostly from knowledge up to mid-2026: the research crawler ran out of credits, so prices and claims there are unverified. The economy and API facts come from web-search extracts of official pages; spot-check anything you build a business decision on.

## 1. The top clipping tools, taken apart

The leaders are OpusClip, Vizard, Klap, Submagic, StreamLadder, Eklipse, Spikes Studio, quso.ai, Munch and Reap. Most clippers finish their edits in CapCut.

### What they all do

1. Speech-to-text with word timings (a Whisper-class model).
2. Candidate clips cut at sentence boundaries.
3. An LLM grades each candidate against a rubric and writes a title and hook. OpusClip's "virality score" (with Hook, Flow, Value and Trend sub-grades) is almost certainly an LLM grade, not a model trained on real view counts.
4. Face detection and active-speaker tracking, then a smoothed 9:16 crop.
5. A template renderer: animated captions, keyword highlights, emoji, B-roll, transitions, sound effects, zooms.
6. A scheduler that posts to TikTok, YouTube, Instagram and more.

### Where each one stands out

- **OpusClip:** prompt search over the video ("ClipAnything"), object tracking ("ReframeAnything"), the most-known brand. Users report its scores don't predict views and clips often start mid-thought.
- **Submagic:** the best caption styling, B-roll, sound effects and zooms, with average moment picks.
- **StreamLadder:** streamer-specific. You draw the facecam and gameplay boxes, so its crops are reliable. Imports Twitch and Kick clips.
- **Eklipse:** detects game events (kill feeds, victory banners) per game. Misses funny and story moments.
- **Klap and Vizard:** fast and cheap, with public APIs other apps build on.
- **quso.ai:** a full social suite, plus an agent connector (MCP) to find, render and schedule clips.

### What clippers complain about

- Bad picks: generic segments, cut mid-sentence, the punchline missed.
- Wrong reframes: the wrong speaker followed, jitter, bad facecam crops, multi-camera podcasts.
- Caption errors: streamer names and slang misspelt, too many emoji.
- Per-minute credits: one 8-hour stream (480 credits) uses more than a typical $15–29 monthly plan includes. Watermarks on free tiers.
- Speed: queues, failures on long VODs, nothing while the stream is live.

### What none of them do

- Connect to the campaigns that pay clippers: there's no submission tracking and no proof of views.
- Use the clips viewers already made of a stream as the signal for what to clip.
- Clip while a stream is still live.

### What Clip Factory does about each

| Gap | Clip Factory |
| --- | --- |
| Picks that don't predict views | Claude reads the whole transcript with audience signals: Twitch community clips (placed on the VOD with `vod_offset`), YouTube's Most replayed, chat replay, timestamped comments. It proposes about twice as many moments as needed, then looks at six frames of each and drops the ones that don't hold up on screen. Your own posts' results feed back as direction per creator. |
| Mid-sentence cuts, missed payoffs | Cut points snap to sentences and scene cuts and never split a word. A cold open puts the payoff first. |
| Wrong crops on streams | Facecam detection plus action tracking that never shows the facecam twice. |
| Misspelt names and slang | A word list per creator primes Whisper. A second, most-accurate transcription pass runs on just the chosen minutes. A word that still comes out wrong is fixed once: in every short, caption and waiting post of the job, remembered for later VODs, and added to the creator's word list. Only the shorts that show it render again. |
| Getting the exact moment you wanted | Search what was said and make a short from any hit or range, or type times (`12:30-13:05 the clutch`, `1:02:00+40`). `--clip` does the same from the terminal. Moments you list are made first. "Clip that" said on stream becomes a pick, cut before the call. |
| Fixing one short without redoing the job | Trim, retitle, re-hook or delete one short. Only that short renders again; a new title with no title bar renders nothing. Waiting posts take the new text, unless you rewrote their caption. |
| Submissions a campaign would reject | Each campaign post is checked against the campaign's rules before it goes out: status, budget and end date, platform and length, required text, hashtags and mentions, the on-screen disclosure and watermark, the creator, and reuse. One that would fail is held with the reasons; **Post anyway** overrides it. |
| Several VODs, many lengths | Paste several links or drop several files at once; each becomes its own job. Length presets from 10–15 s to 61–90 s. |
| Credits and watermarks | It runs on your machine. The only cost is Claude (cents per VOD), and only if you add a key. |
| Speed | The autopilot picks up new VODs as they're published. The fast lane turns viewers' Twitch clips into shorts within the hour. |
| Campaigns | Campaigns with rates, thresholds, caps, fees and submission windows. A submit queue with countdowns and browser alerts. Earnings per campaign, creator and platform. |

## 2. How clippers get paid

### Content Rewards

Content Rewards started on Whop and has been its own app at contentrewards.com since August 2026. It's the biggest marketplace.

- **Who pays:** brands, streamers, labels and agencies fund campaigns. The minimum budget is $1,000, and a campaign pauses when its budget runs out.
- **Rates:** across 710 campaigns in November 2026, the median was $1.00 per 1,000 views and half paid $1–2. YouTube is slightly higher at $1.10. Streamer campaigns pay $0.25–3, UGC and tech or health about $2. The median cap is $200 per clip.
- **What actually got paid:** early 2026 figures show $2.58M paid on 6.6B submitted views. That's about $0.39 per 1,000 submitted views, and about $305 per paid clipper. Most clips earn little.
- **Submitting:**
  - Post first, then submit the link while the post is public and **under 30 minutes old**.
  - **Views count only from submission.**
  - One campaign per post, once.
  - Some campaigns approve a draft before you post.
- **Approval and verification:**
  - The brand reviews every clip. A rejection must cite a written rule, and you get one appeal.
  - Views are read through the platforms' APIs, and a bot score can hold payment.
  - Captions need the handle and hashtag, plus a disclosure where the brief asks for one. Some briefs require proof of audience geography (an analytics screen recording).
- **Payouts:**
  - Per-view campaigns pay in rounds: 7 days of earning, then a 3-day hold.
  - A clip stops earning 30 days after submission.
  - Per-view campaigns take a 10% fee.
  - Money not yet settled is clawed back if a clip is rejected later.
- **API:** there's no API to list campaigns or submit posts. Live campaigns are listed at contentrewards.com/c/discover. The Whop-hosted version only exports submissions as CSV for campaign owners.

### Other places clippers find paid work

- **Vyro (MrBeast):** about $1–3 per 1,000 views, with a cap per post.
- **Clipping (clipping.net):** pays $300–1,500 per million views, past a per-clip threshold.
- **Smaller marketplaces and agencies:** ClipAffiliates, FindClout, Vues, clip.tech, Clip Farm, Promote.fun and others, at about $0.09–3 per 1,000 views.
- **Streamers' own Discord programs:** one Kick streamer paid about $1.4M to 303 clippers in 5 weeks, at $40–50 per 100,000 views.

### Where the views go

Views concentrate on a few creators. In one 30-day count, IShowSpeed had 4,835 clips from 1,087 clip accounts (1.08B YouTube views) and Kai Cenat had 3,266 from 759 accounts. Big audiences mean demand, but also crowded feeds.

### What top earners make

Earnings are self-reported:

- Beginners: $100–500 a month.
- Consistent clippers: $1–3k.
- A few running 20+ accounts: $30k+.

Content Rewards' own worked example comes to about $9–10 an hour.

## 3. The rules that can end it

- **YouTube's reused-content policy** is judged across the whole channel. It doesn't care about permission or fair use: a campaign brief doesn't protect a clip channel's monetisation.
  - Since July 2025, the "inauthentic content" rule targets mass-produced uploads.
  - Shorts that aren't original get no revenue share.
  - Three copyright strikes in 90 days ends the channel and any channels linked to it.
- **TikTok:**
  - Unoriginal content, or another platform's watermark, keeps a video off the For You feed and out of Creator Rewards.
  - Multiple accounts are allowed, but coordinated networks, bulk automation and fake engagement are banned.
  - Its posting API only posts privately until your app passes TikTok's audit.
- **Instagram:**
  - Reposts without real changes lose recommendations; added watermarks or subtitles don't count as changes.
  - Only the original of duplicates gets recommended.
- **Duplicates:** platforms match videos by how they look. Posting the same file to two accounts on one platform links them.
- **Permission:** a campaign licenses the footage for that campaign's clips only. Outside a campaign you need the creator's written permission (a brief, Discord rules, written consent) or a fair-use argument. The strongest form is the creator adding your channel to their Content ID allowlist.
- **Disclosure:** the FTC wants paid promotion disclosed in the video itself. "#ad" is enough.
- **Bought views** get you permanently banned from every campaign.

## 4. The workflow of a top earner, automated

| # | What top earners do | What Clip Factory does |
| --- | --- | --- |
| 1 | Rank open campaigns by rate, cap and budget left; skip unclear rights | **Campaigns** holds each one's rate, threshold, cap, fee, budget left, submission window and rules. "Find campaigns" opens the public listing. **Read a brief** turns a pasted campaign page into one. Each is ranked for your accounts (Prioritize, Good, Skip or Needs an account), with reasons. Only creators with a campaign or written permission are clipped. |
| 2 | Pick 1–3 creators with demand, a steady schedule and room to compete | **Who to clip** ranks your creators: pay 35%, audience 25%, a fresh VOD 20%, community clipping 10%, your track record 10%. Every score comes with reasons. **Worth a look** finds new ones: Twitch's biggest live channels with their 24-hour clip views, Kick's live list, YouTube's trending long-form. |
| 3 | Note each brief's tags, sound, disclosure and proof rules | Campaign rules: required caption text, hashtags and mentions, platforms that count, length limits, an on-screen disclosure, and direction that Claude reads when picking. |
| 4 | One theme page per creator on each paying platform, a different edit per account | **Accounts:** give an account creators to make it a theme page. Each short goes to one account per platform, so no account gets the same file as another on that platform. Each account shows its own followers, median views, posting rate and recent posts, read from its platform every 12 hours. **Workspaces** group a niche's creators, accounts and campaigns. The **Account audit** flags platforms a campaign pays on that you have no account for, accounts whose posts drift off their niche, and accounts gone quiet. |
| 5 | Catch fresh streams; find moments from clip and chat spikes | **Autopilot** scans every 30 minutes for finished VODs. The **fast lane** turns the clips viewers make into shorts within the hour. YouTube creators' feeds are read every 5 minutes, so a new upload is clipped as soon as it's public. Community clips, replays and chat drive the picks. |
| 6 | Hook in the first 2 seconds, captions, split screen, vertical | A cold open on the payoff with the hook, a facecam/gameplay split, punch-ins, word-timed captions with key words lit, a whoosh into each cut, measured −14 LUFS. Each workspace's style (hooks, title patterns, length, pacing) comes from the most-viewed Shorts in its niche over the last 30 days. |
| 7 | Post and submit within 30 minutes, with tags and #ad | Posts go out across your posting hours. A campaign's submit window starts a countdown in **Submit to campaigns**, with a browser alert. "Ask me before posting" holds each post until you're there to submit it. |
| 8 | Track every clip until its cap or the 30-day limit | Views refresh every 3 hours. Earnings follow each campaign's terms (only views after submission where that applies, less the fee). The amounts actually paid are recorded per post. |
| 9 | Proof, one appeal, never buy views | Your post links and view history are kept per campaign. The app never buys or fakes engagement. |
| 10 | Move effort to what gets paid | **What's working** shows median views by kind of clip and your best clips. The autopilot hands that to Claude as direction for each creator, and your track record feeds the ranking. In each workspace, the tuner compares clip length, cold open and caption style on retention (percentage watched, swipe-away rate, engagement) and switches to what wins. |

Claude can run every row through Clip Factory's own MCP server (see [Claude as your manager](../README.md#claude-as-your-manager-mcp)). It reads the briefs you paste, audits your accounts with their own numbers, sets up workspaces, researches each niche's style, runs the autopilot and lists what to submit. Applying and submitting stay on the campaign sites, which have no API for them.

## Sources

- Content Rewards: [Is it part of Whop](https://contentrewards.com/articles/is-content-rewards-part-of-whop) · [Pricing](https://contentrewards.com/pricing) · [CPM rates, Nov 2026](https://contentrewards.com/articles/clipping-cpm-rates-november-2026) · [Clipping streamers](https://contentrewards.com/articles/get-paid-clip-streamers) · [Mega clipping guide](https://contentrewards.com/blog/mega-clipping-guide-content-rewards) · [Terms](https://contentrewards.com/terms) · [Submit a video](https://help.contentrewards.com/en/articles/15319814-submit-a-video) · [Approval](https://help.contentrewards.com/en/articles/15319801-approval-and-review) · [Why clips get rejected](https://contentrewards.com/articles/why-clips-get-rejected) · [View fraud](https://contentrewards.com/articles/clipping-view-fraud) · [Payouts](https://help.contentrewards.com/en/articles/15319815-payouts) · [Fees](https://help.contentrewards.com/en/articles/15725120-how-your-payout-fees-work) · [Is clipping legal](https://contentrewards.com/articles/is-clipping-legal) · [Discover campaigns](https://contentrewards.com/c/discover)
- Whop: [Content Rewards (Whop-hosted)](https://docs.whop.com/memberships-and-access/third-party-apps/content-rewards) · [Bounties API](https://docs.whop.com/developer/bounties/overview)
- Other marketplaces: [Vyro](https://www.tubefilter.com/2025/10/14/mrbeast-vyro-clipping-platform-viewstats-expansion/) · [Clipping (Bloomberg)](https://www.bloomberg.com/news/articles/2025-10-28/paid-armies-of-clippers-boost-internet-stars-like-mrbeast) · [Platform comparison](https://cut.pro/en/blog/clipping-campaign-platforms-comparison-2026) · [N3on's clippers](https://www.tubefilter.com/2026/04/29/n3on-spending-millions-stream-clippers-tiktok-kick/amp/) · [Clip economy (CreatorDB)](https://creatordb.app/creator-news/the-rise-of-the-clip-economy/)
- Rules: [YouTube reused content](https://support.google.com/youtube/answer/1311392) · [Shorts monetisation](https://support.google.com/youtube/answer/12504220) · [Copyright strikes](https://support.google.com/youtube/answer/2814000) · [TikTok integrity](https://www.tiktok.com/safety/en/policies-and-engagement/integrity-authenticity) · [Instagram originality](https://creators.instagram.com/recommendations-and-originality) · [Facebook unoriginal content](https://creators.facebook.com/blog/combating-unoriginal-content) · [FTC endorsement guides](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking) · [Content ID allowlist](https://support.google.com/youtube/answer/6070344)
- APIs: [Twitch Helix](https://dev.twitch.tv/docs/api/reference) · [Kick public API](https://github.com/KickEngineering/KickDevDocs) · [YouTube Data API quota](https://developers.google.com/youtube/v3/determine_quota_cost) · [TikTok Content Posting](https://developers.tiktok.com/doc/content-posting-api-get-started) · [TikTok sharing guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines) · [Instagram content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/)
- Tools: [AI clipping tools report (Reap)](https://reap.video/reports/state-of-top-ai-video-clipping-tools-2026) · ["They all kind of suck" (r/podcasting)](https://www.reddit.com/r/podcasting/comments/1u10gdn/ive_tested_a_pile_of_ai_clipping_tools_and_they/)
