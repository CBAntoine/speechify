# GTA 6 Secrets Map: the talking map of Leonida

> **Also in this repo: [Rainmaker](rainmaker/README.md)**, a separate app in `rainmaker/`. It's an AI-first agency CRM (a simpler GoHighLevel alternative) that finds local-business clients, runs your pipeline with Claude agents and builds tailored ads. It has its own `package.json`; run it with `cd rainmaker && npm install && npm run dev`.

An unofficial GTA VI companion site. Players talk to **Sol**, a voice guide built on ElevenLabs Agents. Sol flies the map to any secret, pin or street and opens a popup that explains it. It can also draw a route with turn-by-turn directions, give tips with confidence labels, and read out the day's news. The news and community pins update every day on their own.

> GTA 6 Secrets Map is a fan site. It is not affiliated with Rockstar Games or Take-Two Interactive. The map is **real-world Florida** (the place Leonida parodies) standing in for the game world. It never copies Rockstar's in-game map.

## What's in it

| Area | How it works |
| --- | --- |
| Map | MapLibre GL (WebGL). The state view is built from Natural Earth plus AWS seafloor data, self-hosted in `public/geo`. From about zoom 10 it shows every street, building, shop and house number from OpenStreetMap through OpenFreeMap vector tiles, with 3D buildings when you tilt. Label fonts are self-hosted. |
| Voice guide | ElevenLabs agent `agent_7001m7t6yy2fekkta6jf0fnq0t14` ("Sol"). It has 8 client tools that drive the map in the browser (`src/components/voice/voice-tools.ts`). |
| Fly-to + popups | `show_location` (pins) and `go_to_place` (pins, regions, or any real street or landmark via `/api/geocode`) fly the camera in and open a popup. |
| Routes | `plan_route` and the popup's "Route from…" button use `/api/route`, which proxies any OSRM server. The route card offers drive, walk or bike and lists every step. If routing is down, the site draws a straight line and says so. |
| Daily updates | `.github/workflows/daily-intel.yml` runs at 10:17 UTC. It pulls RSS feeds (`data/sources.json`), dedupes, tags and writes `data/news.json`, plus an AI brief if `ANTHROPIC_API_KEY` is set. It also publishes community pins a curator approved. |
| Money | AdSense slots (house ads until configured), Amazon affiliate links, the **Crew Pass** membership (Stripe Payment Link: more voice time, no ads), and a Resend newsletter. |

## Run it locally

```bash
npm install
cp .env.example .env.local   # fill in what you have; everything optional degrades gracefully
npm run dev                  # http://localhost:3000
npm test                     # pipeline + routing unit tests
```

## Deploy (Vercel)

1. Import the repo in Vercel (vercel.com/new) and add `ELEVENLABS_API_KEY`: an ElevenLabs key with **ElevenLabs Agents: Write** access. That is the only required variable; the agent ID, site URL and cookie secret have working defaults (setting `SESSION_SECRET` is still recommended). The agent is private, so the site mints short-lived conversation tokens server-side. Other variables in `.env.example` switch on each money feature.
2. Merge to the default branch. Scheduled GitHub Actions only run there. Add `ANTHROPIC_API_KEY` as a repository secret if you want AI-written briefs. Run the workflow once by hand from the Actions tab to check it.
3. Stripe: create a Payment Link for Crew Pass and set "After payment" to redirect to `https://YOUR-DOMAIN/crew-pass/success?session_id={CHECKOUT_SESSION_ID}`.
4. Before heavy traffic, point `GEOCODER_URL` and `ROUTING_URL_*` at your own (or paid) Nominatim/OSRM. The public OpenStreetMap servers are for light use. Responses are cached in memory and at the CDN.

## The voice agent

Tools on the agent and the handlers that serve them:

| Tool | Does |
| --- | --- |
| `show_location` | Fly to a pin by id, open its popup and guide |
| `go_to_place` | Fly to a pin, region or real street or landmark at street level, with a popup |
| `plan_route` | Draw a route with directions (origin optional) |
| `search_map`, `focus_region`, `get_tips`, `get_latest_news`, `reset_map` | Search and highlight pins, region overviews, tips, today's news, reset |

At connect time the page sends Sol the date, the player's tier, what they're viewing, and the live pin directory, so new pins work the same day. Five agent tests cover pin fly-to, street fly-to, routing, news and refusing piracy, and all five pass. Re-run them in the ElevenLabs dashboard after changing the prompt. `.claude/settings.json` pre-approves agent-config edits for Claude Code sessions in this repo.

## Community pins

"Pin a find" files a GitHub issue labelled `submission`. A curator edits its JSON block if needed and adds the `approved` label. The next daily run publishes the pin, comments and closes the issue.

## Data and credits

Map data © OpenStreetMap contributors (ODbL) via OpenFreeMap and OpenMapTiles. Natural Earth (public domain). AWS Terrain Tiles. News headlines link to the original publishers; the site never republishes articles. Pins carry confidence labels: **Confirmed**, **Reported** or **Theory**. Theories are the site's own inferences and are labelled as such.

## Also in this repo: Clip Factory, gameplay VODs into shorts

[`clipfactory/`](clipfactory/README.md) is a separate app that runs on your computer. Paste a YouTube, Twitch or Kick link (or drop a recording) and it makes captioned 9:16 shorts: the facecam on top, the action below, dead air cut, a hook on screen and a slow-motion replay of the climax. Up to 18 open-source repos do the work (yt-dlp, PySceneDetect, WhisperX, auto-editor, MediaPipe, YOLO, SAM 2, Demucs, DeepFilterNet, F5-TTS, Real-ESRGAN, RIFE, FFmpeg and more), and Claude picks the moments. A live dashboard shows each step as it runs, and it can post the shorts to your YouTube channel, now or on a schedule. It has its own `package.json`: `cd clipfactory && npm install && npm run setup && npm run dev`.

## Also in this repo: Patch, a voice assistant for your home WiFi

[`patch/`](patch/README.md) is a separate app you run on your own computer. It finds every device on your home network and says exactly what each one is (make and model), controls lights, TVs, speakers, plugs, printers and more (including TV channels, apps, YouTube and web searches on the TV), and runs a network tune-up, all by talking or typing to an ElevenLabs agent called Patch. It has its own `package.json` and is not part of the website build. Start with `cd patch && npm install && npm start`, or try it on a simulated home with `npm run demo`.

## Also in this repo: Mainstreet, an agent crew that sells websites to local businesses

[`mainstreet/`](mainstreet/README.md) is a separate app that runs 24/7 on your computer or a small server. Its crew of agents (Scout, Diagnoser, Builder, Filmer, Pitcher, Checker, Closer) does the selling:
- scans Google Maps for businesses with no website, a dead one or one from 2014
- builds each one three designs with their real details, plus a 10-second video with an ElevenLabs voiceover
- pitches them within compliance rules, handles replies and Stripe payment, and launches the site

You run it by talking to **Atlas**, an ElevenLabs voice agent that knows everything happening in the business and takes orders ("approve the first one", "scout med spas in Asheville", "pause the pitcher"). It has its own `package.json`: `cd mainstreet && npm install && npm run setup && npm run demo`.

## Also in this repo: Pilot, an app that runs your Android phone for you

[`pilot/`](pilot/README.md) is a native Android app. Tell it what to do by voice or by typing ("text Mom I'm running late", "turn on Do Not Disturb", "open YouTube and play some lo-fi") and it uses your apps the way you would: it reads the screen and taps, types and scrolls through Android's accessibility service, and calls, texts, sets alarms and changes settings directly. Claude does the thinking with your own API key, and Pilot asks before anything it can't take back. Install `Pilot.apk` from the [Pilot for Android release](https://github.com/CBAntoine/speechify/releases/tag/pilot-android). It has its own Gradle build: `cd pilot && ./gradlew assembleRelease`.

## Also in this repo: Bloodline, a Solana trading bot and fake-token detector for your phone

[`bloodline/`](bloodline/README.md) is a native Android app. Every hour it scans the newest Solana launches, sorts each one by its creator's track record (rotten, unknown or clean), and runs a fake-token check: impersonators, tokens you can't sell, prices with no real SOL behind them, freeze and mint authorities, Token-2022 traps, wash trading. It follows every token for 24 hours, paper-trades two strategies on live Jupiter quotes, checks positions every few minutes, and sends a daily scorecard on whether rotten tokens really crash more than unknown ones. Live trading from a wallet on the phone is off until you set it up, and hard limits fence it in. Install `Bloodline.apk` from the [Bloodline for Android release](https://github.com/CBAntoine/speechify/releases/tag/bloodline-android). It has its own Gradle build: `cd bloodline && ./gradlew :app:assembleRelease`, and the same engine runs from a terminal with `./gradlew :engine:run --args="run"`.
