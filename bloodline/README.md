# Bloodline

A Solana trading bot for your Android phone that sorts new tokens by their creator's track record,
catches fake tokens, and paper-trades on live prices until it has earned the right to touch real
money.

Every hour it scans the newest launches, works out each creator's **bloodline** (rotten, unknown or
clean), runs a fake-token check, and follows every token for 24 hours whether it buys or not. Every
few minutes it checks open positions against real Jupiter quotes and sells on its exit rules. Once a
day it sends you a **scorecard**: do tokens from rotten creators really crash more often than
unknown ones, is the difference bigger than luck, and is either strategy making money?

It runs on the phone itself. There is no Bloodline server: the phone talks straight to pump.fun,
Jupiter, DexScreener and Solana.

## Install it

1. On the phone, open the [Bloodline for Android release](https://github.com/CBAntoine/speechify/releases/tag/bloodline-android)
   and tap **Bloodline.apk**.
2. Open the download. If Android asks, allow installs from your browser (or Files app), then tap
   **Install**. If Play Protect says it doesn't recognise the app, choose **More details → Install
   anyway**.
3. Open **Bloodline**. The **Set up** card asks for three things:
   - **Notifications**, for the daily scorecard and alerts.
   - **Alarms & reminders**, so Android wakes the bot on time for each check.
   - **Run without battery limits**, so Android doesn't pause it while the phone sleeps.
4. Tap **Start bot**. The first scan starts straight away and takes a minute or two.

It needs Android 8 or newer. It's built against Android 17 (API 37) and tested in an Android 15
emulator on live data.

## What it does, and when

| When | What |
| --- | --- |
| Every hour (30 min to 2 h in More) | Takes the ~100 newest pump.fun launches plus Jupiter's newest pools on any launchpad, and the tokens trending in the last hour. Classifies each one's bloodline, runs the fake-token check, starts following it for 24 hours, and lets each strategy buy what passes. |
| Every 3 minutes (2 to 10) | Prices every open position with a real Jupiter sell quote, applies the exit rules, raises rug alarms, and takes the 15-minute, 1-hour, 4-hour and 24-hour snapshots of every token it follows. |
| Once a day (9:00 by default) | Builds the scorecard and sends it as a notification, starting once the bot has 6 hours of data. The full version is on the **Scorecard** tab, where **Score it now** builds one any time and **Share** sends it anywhere. |

The phone notification shows the bot is running, with both paper accounts, open positions and the
next scan, plus **Scan now** and **Stop** buttons.

## The fake-token check

Every token gets a verdict, with a plain-English reason for each flag:

- **FAKE**: built so you can't get your money out. Don't buy it.
- **Danger**: other critical risks. Most tokens like this go to zero.
- **Caution**: warning signs. A gamble.
- **No red flags**: nothing found. For a new memecoin that still isn't the same as safe.

What it looks for:

| Check | What it catches |
| --- | --- |
| **Impersonation** | A token using the ticker or name of a verified token with a different address, such as a new "USDC" or a coin calling itself BTC. Lookalike letters (a Cyrillic С in USDС) and `$` prefixes don't hide it. Backed by Jupiter's list of ~3,800 verified tokens, refreshed every 3 days. |
| **Can't sell (honeypot)** | It asks Jupiter to buy a position's worth and sell it straight back. If a buy route exists but no sell route does, it's flagged. A big loss on that round trip flags a hidden tax or a thin pool. |
| **Phantom price** | Reads pump.fun's bonding curve on-chain. On an honest curve, every holder selling at once gets back exactly the real SOL in it. When the curve's "virtual" SOL has been inflated, the price shows a market cap with almost no real money behind it, and whoever buys becomes everyone else's exit. This includes pump.fun's Mayhem-mode coins, where an AI agent holds a billion tokens and trades against buyers. |
| **Authorities** | A creator who can still **mint** more tokens or **freeze** your wallet's tokens. That's normal for USDC (Circle can freeze), so verified tokens are let off. |
| **Token-2022 traps** | A permanent delegate (someone can take your tokens), non-transferable tokens, accounts frozen by default, pausable transfers, transfer hooks, transfer taxes (and whether the tax can be raised), metadata that can be changed. |
| **Who holds it** | Top-10 wallets above 30% or 50%, a creator still holding a large share, a big market cap held by fewer than 10 wallets. |
| **Wash trading** | Jupiter's organic-activity score is low despite real volume, or dozens of trades come from a handful of wallets. |
| **Liquidity** | A market cap far above the pool's liquidity, or a tiny pool. |
| **Jupiter Shield** | Jupiter's own warnings, for example "may not be sellable". |
| **Bloodline** | A rotten bloodline is a warning on its own (see below). |

Share any token to Bloodline from another app (an address, or a DexScreener, pump.fun or Solscan
link), or paste it on the **Tokens** tab, to get the full check with everything above.

## Bloodlines

The creator wallet's history, from Jupiter's audit data (how many coins the wallet has launched and
how many graduated) and pump.fun's list of its earlier coins:

- **Rotten**: a coin factory (10+ earlier coins and fewer than 1 in 5 graduated), 5+ coins with none
  graduated, 80%+ of its recent coins dead, or a **launcher family**, where the wallet that first
  funded it also funded 3+ other creators, or 2 that are rotten in their own right.
- **Clean**: at least 1 in 5 of its coins graduated, or most of its recent coins are still alive.
- **Unknown**: a first coin, or a history that says nothing either way.

To find a family it traces each fresh creator wallet back to the sender of its first SOL. Most
creators are funded straight from an exchange or a bot service, which fund thousands of wallets and
hide any family. Those are recognised, either from a list of busy exchange hot wallets or by doing
100 transactions within an hour, and labelled instead of being counted as family.

The rules are versioned, so a scorecard never mixes two definitions.

## The scorecard

This is the experiment. Every token a scan classifies is followed for 24 hours, whether or not
anything buys it, with its price taken 15 minutes, 1 hour, 4 hours and 24 hours later. For each
bloodline the scorecard counts how many fell 50% or more, fell 90% or more, or doubled, and their
median return. It compares rotten against unknown at the deepest checkpoint both groups have reached
in numbers. Because most dead launches never trade at all (so their price never "falls"), it also
compares how many drew no new buyers in their first hour.

Two more comparisons ask whether bloodline adds anything the fake-token check doesn't. One repeats
the "fell 50%+" test using only tokens that passed the fake check, the only ones the strategies buy.
The other compares how often each bloodline was rated fake. In the first two hours of live data,
32% of rotten tokens were rated fake against 4% of unknown ones, and among tokens that passed the
check, rotten and unknown crashed at the same rate (7% vs 9%).

For each comparison it gives a **p-value** (Fisher's exact test for the rates, Mann-Whitney for
returns): the chance of a gap at least that big if bloodline made no difference. "Fell 50%+" is the
question the experiment was set up to answer, so it counts as real under 0.05. The other six are
extra looks at the same tokens, and the odds that at least one of six shows p under 0.05 by luck
alone are about one in four, so they're held to Holm's correction (the smallest p has to beat
0.05/6, the next 0.05/5, and so on). One that is under 0.05 but doesn't clear that bar is marked
"suggestive". The scorecard reruns every day on more data, so trust a gap once it has held for a
few days.

A useful answer needs a few days. Most launches come from serial launchers, so rotten tokens pile up
fast while unknown ones arrive at roughly 15 to 20 a scan. **More → Export CSV** saves every
followed token with its outcomes for a spreadsheet.

**The learner.** A small logistic-regression model learns from every followed token to predict
whether it will be up 20% or more an hour later. It's graded only on tokens it hadn't learned from
yet, and the scorecard reports its AUC (0.5 is a coin flip). It gets a say in trades only once that
AUC holds at 0.55 or better over 300 tokens; then strategies only take tokens in its top 30%.

## The strategies

Both run side by side, each with its own $500 of paper money, so the scorecard can compare them.
Neither has proven an edge.

- **Bloodline sniper** tests the original idea: it buys launches under 15 minutes old whose creator
  isn't rotten, if they pass the fake-token check and sell back cleanly. $30-ish positions (6% of
  the account), a 35% stop-loss, half sold at +100%, the rest on a 30% trailing stop.
- **Survivor momentum** waits for tokens that lived through their first 20 minutes: $10K+ liquidity,
  80+ holders, top holders under 45%, decent organic activity, up 5% to 300% in the last hour with
  more buyers than sellers. 5% positions, a 20% stop, half sold at +40%, the rest on a 20% trailing
  stop.

Both also move the stop to break-even once a trade has run, give up on trades going nowhere, stop
for the day after losing 10 to 15% of the account, and pause after a run of losses. Everything is
adjustable under **More**.

Each scan, every strategy with room for another position gets its 8 best-looking candidates through
the full check (on-chain data, Shield and a real round-trip quote), so a busy hour of launches can't
starve the survivor strategy. A strategy that's already full spends no checks. **Home → Last scan**
shows each strategy's funnel (how many tokens fit its screen, were fully checked, passed and were
bought) and the most common reasons it passed on the rest.

**Paper trades are priced like real ones.** Every buy and sell uses a live Jupiter quote for the
exact size, including pool fees and price impact, plus Jupiter's fee, network fees and the token
account's rent, then takes 1% more off for the price moving while a real order would land. A $30
pump.fun round trip loses about 5% before the price moves at all. Real trading still adds failed
transactions and front-running, so real results are usually a bit worse than paper.

## Live trading (off until you turn it on)

1. **More → Wallet → Create wallet** (or **Import a key** from Phantom or Solflare). The wallet lives
   on the phone. Its secret key is encrypted with a key held in Android's keystore and is never sent
   anywhere.
2. **Copy address** and send it a small amount of SOL from your main wallet or an exchange.
3. **More → Live trading**: pick the strategy, set the maximum SOL per trade (0.05 by default),
   how many can be open at once (2), and the daily loss that stops it for the day (0.15 SOL). Turn it
   on and type LIVE to confirm.

The strategy's signals then also trade real SOL through **Jupiter Ultra**, which finds the best
route, sets priority fees and lands the transaction. Before signing, the app checks the transaction
is for its own wallet and for the swap it asked for. Exits run on the same rules, from the actual
token balance. No setting can make a single trade bigger than 2 SOL, and 0.02 SOL always stays
behind for fees. **Trades → Sell all** sells everything now.

Any token's page also has **Buy for real**, which asks you to confirm first.

Before you turn it on: wait until the scorecard shows the strategy making money over 50+ paper
trades. The app says so on the Live trading card until then. Most new Solana tokens go to zero.

**Getting money out:** **More → Wallet → Send SOL out**, or **Show secret key** to import the wallet
into Phantom.

## Settings worth knowing

- **Helius key (optional).** Solana's public RPC is free but rate-limited. A free key from
  [helius.dev](https://www.helius.dev) makes the on-chain checks faster and more reliable. It's
  stored encrypted, like the wallet.
- **Notify me of paper trades.** Off by default: the sniper can trade a dozen times a day. Live
  trades always notify.
- **Reset paper** puts both accounts back to $500 and keeps the experiment's data. **Restart
  experiment** wipes the followed tokens, the scorecards and the learner.

## Data, battery and privacy

- **Data:** roughly 15 to 30 MB a day, most of it the hourly scans. The verified-token list (about
  5 MB) refreshes every 3 days.
- **Battery:** the phone sleeps between checks. An alarm wakes it for each one, and it holds a wake
  lock only while that check runs. If the phone is idle and unplugged, Android may space checks
  about 10 minutes apart; plugged in, they run on time.
- **What leaves the phone:** requests to pump.fun, Jupiter, DexScreener and your Solana RPC, which
  include the addresses of the tokens it checks and, with live trading, your wallet's address and
  signed transactions. Nothing else: no accounts, no analytics, no Bloodline server.

## Run it on a computer instead

The same engine runs from a terminal, so it can keep collecting history on a computer or a server:

```bash
cd bloodline
./gradlew :engine:run --args="run"                         # keep going (Ctrl-C to stop)
./gradlew :engine:run --args="run --minutes 120 --scan-every 30"
./gradlew :engine:run --args="scan"                        # one scan, with each strategy's funnel and time per API
./gradlew :engine:run --args="check <token address>"       # full fake-token check
./gradlew :engine:run --args="scorecard"
./gradlew :engine:run --args="csv experiment.csv"
```

State lives in `bloodline-data/` (change it with `--dir`). Set `HELIUS_API_KEY` to use Helius. The
computer version is paper-only.

## Build it

```bash
cd bloodline
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew :engine:test            # unit tests on real saved pump.fun, Jupiter and Solana responses
./gradlew :app:assembleRelease    # app/build/outputs/apk/release/app-release.apk
```

`.github/workflows/bloodline-android.yml` builds every change, runs the unit tests, runs the e2e
build in an Android 15 emulator on live data (a real scan, a check of the real USDC, the background
service starting, a scorecard, and a screenshot of each screen), then publishes Bloodline.apk to the
release.

**Updates that keep your data.** Each CI build is signed with a fresh key unless the repository has
its own, so Android makes you uninstall the old version first, and uninstalling deletes the wallet
and history. To sign every build with one key, create it once and add it as two repository secrets:

```bash
keytool -genkeypair -keystore bloodline.jks -alias bloodline -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Bloodline"
base64 -w0 bloodline.jks   # → secret BLOODLINE_KEYSTORE_B64; the password you chose → BLOODLINE_KEYSTORE_PASSWORD
```

Keep `bloodline.jks` out of the repository. Until then, export the wallet's secret key or send its
SOL out **before** uninstalling.

## Code map

| Path | What's there |
| --- | --- |
| `engine/…/sources` | pump.fun, Jupiter (tokens, quotes, Ultra, Shield, holdings), DexScreener, Solana RPC with Token-2022 and bonding-curve parsing |
| `engine/…/analysis` | `RugRadar` (the fake-token check), `Impersonation`, `Bloodline` + `FunderTracer`, `Learner` |
| `engine/…/trading` | Entry screens, position sizing, risk brakes and exits |
| `engine/…/research` | The 24-hour follow-up, the statistics and the scorecard |
| `engine/…/engine` | `Engine` (scan, check, tick, trading, inspect) and its file store |
| `engine/…/solana` | Base58, Ed25519 keys, transaction signing, SOL transfers, program-derived addresses |
| `app/…` | The Android app: the background service and alarms, notifications, the encrypted wallet, and the Compose screens |
