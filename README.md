# GTA 6 Secrets Map: the talking map of Leonida

> **Also in this repo: [Rainmaker](rainmaker/README.md)**, a separate app in `rainmaker/`. It's an AI-first agency CRM (a simpler GoHighLevel alternative) that finds local-business clients, runs your pipeline with Claude agents and builds tailored ads. It has its own `package.json`; run it with `cd rainmaker && npm install && npm run dev`.

An unofficial GTA VI companion site: a map of secrets, safe codes, Easter eggs, wildlife and collectibles, each with sources and a confidence label. **Sol**, the voice guide, answers out loud, flies the map to the spot, plans hunts and draws routes. News refreshes every day on its own.

> GTA 6 Secrets Map is a fan site. It is not affiliated with Rockstar Games or Take-Two Interactive. The map is **real-world Florida** (the place Leonida parodies) standing in for the game world. It never copies Rockstar's in-game map.

## What's in it

| Area | How it works |
| --- | --- |
| Map | MapLibre GL (WebGL). The state view is built from Natural Earth plus AWS seafloor data, self-hosted in `public/geo`. From about zoom 10 it shows every street, building, shop and house number from OpenStreetMap through OpenFreeMap vector tiles, with 3D buildings when you tilt. In-game place names (`data/places.json`) sit on top. |
| Finds | `data/locations.json`. Each has a confidence label, sources, steps, codes, rewards and, for sets, every known spot. Nearby pins group together as you zoom out. |
| Real life | `data/real-life.json` holds the real Florida places behind the game's, each with an exact pin, what matches, sources and how sure we are. They have a page (`/gta-6-real-life-locations`), a layer on the map (camera pins) and answers from Sol ("what's the Rusty Anchor in real life?"). |
| Named places | `data/gazetteer.json` has about 2,600 shops, bars, hotels and buildings and about 170 streets that have a name in the game, from the [gtadb.org](https://map.gtadb.org) landmark list (CC BY 4.0). They show as rings from about zoom 13, with the game's street names. The search box and Sol answer from them ("the nearest gas station", "bars in Crosstown", "is Club Space in the game?"). |
| Progress | Tick off what you've found. It lives in the browser, with a link that carries it to another device. No account. |
| Guide pages | `/guides`, one page per topic (safe codes, secret missions, Easter eggs and so on, defined in `src/lib/hubs.ts`), and a page for every find. |
| Checklists | `data/goals.json` has the 100% list and the trophies. `/gta-6-100-percent-checklist` and `/gta-6-trophies` fill in from what's ticked on the map. |
| Quick answers | `data/basics.json` has about 100 questions everyone asks about the game (length, map size, saving, healing, money, cars, PC, Online), each with sources. Some open a pin or a list on the map as well (`pins`) and offer what to ask next (`followUps`). They're on `/gta-6-faq`, where a question of your own goes to Sol through `/?ask=…`, and Sol gives the same answers (`src/lib/basics.ts` decides which one a question is after). |
| What you can miss | `data/missables.json` has the four missions that close a chapter for good: what goes, what stays, and what to do first. It feeds `/gta-6-missables`, the "Missable" badge and Sol (`src/lib/missables.ts`). An item with a `pin` shares its tick with the map. A find marked `missable` has to be on this list too, a test checks that. |
| Sol, free | Runs in the browser: the browser's own speech recognition and voice, plus `src/lib/guide-brain.ts`, which answers only from this site's data. No key, no cost, no limit. |
| Sol, live | Optional ElevenLabs agent (`agent_7001m7t6yy2fekkta6jf0fnq0t14`) with 12 client tools that drive the map (`src/components/voice/voice-tools.ts`). Paid by the minute, so it's capped: one chat a week for visitors, ten with a Crew Pass. |
| Routes and hunts | `/api/route` proxies any OSRM server. A hunt strings up to 20 stops into one route. If routing is down, the site draws straight lines and says so. |
| Daily updates | `.github/workflows/daily-intel.yml` is set for 03:43 and 10:17 UTC (GitHub often starts it hours late): headlines from `data/sources.json`, filtered to GTA 6, tagged, ranked and written to `data/news.json`. It then checks that the live site is showing them and opens an issue if it isn't. |

## How it can earn

Every stream stays hidden until its keys are set in Vercel (see `.env.example`), so nothing on the site offers something that doesn't work.

| Stream | Switches on with | Where |
| --- | --- | --- |
| **Talking Maps**: the same talking map built for tours, festivals and towns | `NEXT_PUBLIC_CONTACT_EMAIL` shows an address to write to; `RESEND_API_KEY` + `ENQUIRIES_TO` open a form instead | `/talking-maps`, prices in `src/lib/site.ts` |
| **Crew Pass**: one payment, no subscription | `STRIPE_SECRET_KEY` | `/crew-pass` |
| Shop links | `NEXT_PUBLIC_AMAZON_TAG`, `NEXT_PUBLIC_EBAY_CAMPAIGN` | home page gear section |
| Tour links | `NEXT_PUBLIC_VIATOR_PID` | `/gta-6-real-life-locations` |
| Ads | `NEXT_PUBLIC_ADSENSE_CLIENT` and slot ids | ad spaces (house promos until then) |

## Talking Maps

The same map for anyone with places to show: a hotel, a walking tour, a festival, a town. These pages have their own look and never mention the game.

| Page | What it is |
| --- | --- |
| `/talking-maps` | What it is, what it costs, and the enquiry form |
| `/talking-maps/make` | Free maker: paste a list of places, get a working talking map or tour of up to 20. It lives in the link itself; nothing is stored |
| `/m/<slug>` | One customer's map as a page, with its own share image |
| `/embed/<slug>` | The same map to put inside their website (the only page that may be framed) |
| `/m/<slug>/share` | Their link, embed code and a printable QR poster |

To add a customer's map:

```bash
node --no-warnings scripts/build-map.mjs places.csv --slug old-town --name "Old Town guide" --town "Old Town"
```

Add `--travel driving` when the places are a car ride apart. Three maps are up as demos: `/m/south-beach` on foot, `/m/miami-drive` by car and `/m/ocean-drive`, a tour.

For a tour in a set order, number the stops in a column called `stop` and leave it empty for extras like cafés, or add `--tour` to use every row in order. The map then leads people from stop to stop. Hands-free mode follows their location and speaks up when they reach each one, for as long as the page stays open.

To show somebody a finished sample first, run `node scripts/lock-map.mjs path/to/map.json`. It prints a short link that fits in an email, a contact form or a QR code. The map is published encrypted in `public/p/`, and the key is only in the link, so nobody can read it from this repo. Put the link after the file name to update a sample you've already sent; the link stays the same. With only the link, it prints the map behind it. Delete the file to take the sample down.

It reads a spreadsheet, a Google My Maps export or GeoJSON, looks up missing coordinates (at the front door, not the middle of the building), shows what it found and writes `data/maps/old-town.json`. Check the pins, commit and deploy. The top of the script lists every option. Everything in `data/maps` is as public as the map itself, so keep customers' private details out of it.

What people ask that isn't about one place (dogs, refunds, what to bring) goes in the same file, as a row whose kind is `question`: the question as the name, the answer as the description, and other ways to ask it under `also called`. The guide gives that answer however the question is put, and shows any place the answer names. A place called `Booths 301-340` answers for every number in between.

Opening hours are written like `Mo-Fr 10:00-18:00; Sa 10:00-16:00; Dec 24-25 off; PH off` (PH is public holidays). The guide then answers "what's open now?", "is it open on Sunday?" and "where can we eat at 10 pm?", and leaves closed places out of the walks and drives it plans.

Anything with set dates goes in the same column: `2027 Jun 12 20:00-22:00` for a concert, `2027 Jun 12-13 10:00-18:00` for a market, `2027 Jun 12 11:00+` when nobody has said when it ends. Put the stage or hall in the address, with the same name as its own pin. The guide then answers "what's on now?", "any classes on Saturday?", "who's playing tonight?", "what's on at the main stage?" and "show me the schedule". With the year in front, a date never comes round again.

The guide is `src/lib/tour-brain.ts`, the screen `src/components/tour/`, and the data format and its checks `src/lib/tour-map.ts`.

## Run it locally

```bash
npm install
cp .env.example .env.local   # optional; everything works without keys
npm run dev                  # http://localhost:3000
npm test                     # guide, map logic, data checks, daily pipeline
```

## Deploy (Vercel)

1. Import the repo in Vercel (vercel.com/new) and deploy. No variable is required. Note that Vercel's free plan is for non-commercial use.
2. Scheduled GitHub Actions only run on the default branch. Set the repository variable `SITE_URL` if you use your own domain, and the secret `ANTHROPIC_API_KEY` if you want AI-written briefs.
3. Add keys from `.env.example` for the features you want, then redeploy. Yes/no switches are worked out at build time.
4. Before heavy traffic, point `GEOCODER_URL` and `ROUTING_URL_*` at your own (or paid) Nominatim/OSRM. The public OpenStreetMap servers are for light use. Responses are cached in memory and at the CDN.

## The live voice agent

| Tool | Does |
| --- | --- |
| `show_location` | Fly to a find, or one item of a set, by id or name. Opens its popup and returns codes, steps and rewards |
| `go_to_place` | Fly to an in-game place, a region, or a real street or landmark at street level, with a popup |
| `plan_route` | Draw a route with directions (origin optional) |
| `plan_hunt` | Line up stops for the time they have, in one route |
| `mark_found` | Tick off a find or one item of a set. An unknown name ticks nothing, and one thing never ticks a whole collection |
| `trophies_and_completion` | Answer from the 100% checklist and the trophy list: what's left, how to get one, what can be missed. Ticks one off when told |
| `game_facts` | The quick answers (length, map size, saving, healing, money, cars, PC, Online and so on), how many there are of something, and questions about this site |
| `search_map`, `focus_region`, `get_tips`, `get_latest_news`, `reset_map` | Search and highlight pins, region overviews, tips, today's news, reset |

At connect time the page sends the agent the date, the player's tier and what they're viewing. Fourteen agent tests cover flying to pins, shops and streets, routes, hunts, ticking off, trophies, things to do, facts about the game, reading codes, news, never inventing a code and refusing piracy. Re-run them after changing the prompt. The limits set on the agent itself: 40 chats a day, 5 at once, 3 minutes each, no audio recording, transcripts deleted after 30 days. `.claude/settings.json` pre-approves agent-config edits for Claude Code sessions in this repo.

## Adding finds

1. Add an entry to `data/locations.json`: what it is, how to get it, a `place` from `data/places.json`, how sure you are and links to where it was published. For a set, list the items under `points`, and give each code in `codes` a `spot`: the position in `points` (from 0) of the item it opens.
2. Run `node scripts/place-finds.mjs`. It gives every find and item without coordinates a spot in its place, on land or in water as it should be, beside a street that matches the description. Finds that already have a position never move. For exact control, set `lng` and `lat` yourself (open the map with `?edit=1` to copy them by clicking) or add a line to `scripts/place-hints.json`.
3. Run `npm test`. It checks ids, sources, places and coordinates, that every find and item can be ticked off by name, that asking for any code gets the right one, and that no code is printed where the game makes it random.

`place-finds.mjs --aims` shows what each description points at without changing anything, and `--redo` starts over for finds that already have a pin (`--redo some-id/3` for one item of a set). Corrections by hand go in `scripts/place-hints.json`.

To refresh the shops, buildings and street names, run `node --no-warnings scripts/build-gazetteer.mjs https://map.gtadb.org/data/6/landmarks.json`. It sorts every place into a kind, puts it at its real twin or works out a spot from its neighbours, and leaves out private addresses. The game's own coordinates are never saved.

**Only ever add to the end of a set's `points`.** Players' ticks are saved as `<find id>/<position in the list>`, so reordering or removing an item would tick the wrong thing for everyone.

With a submissions token set, "Pin a find" files a GitHub issue labelled `submission`; add the `approved` label and the next daily run publishes it.

## Data and credits

Map data © OpenStreetMap contributors (ODbL) via OpenFreeMap and OpenMapTiles. Natural Earth (public domain). AWS Terrain Tiles. Names of shops, buildings and streets in the game: [gtadb.org](https://map.gtadb.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), adapted (sorted into kinds, private addresses left out, positions worked out again). News headlines link to the original publishers; the site never republishes articles. Pins carry confidence labels: **Confirmed**, **Reported** or **Theory**. Theories are the site's own inferences and are labelled as such. Several in-game names and real-life pairs come from the community map at [GTADB](https://map.gtadb.org/) (CC BY 4.0).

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
