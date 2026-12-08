<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Trading lab: house rules

These hold for anyone, person or AI, who works on `src/lib/trading/`, `src/components/trading/` or `src/app/api/trading/`. They are the permanent rules of the guide the lab follows, and the lab is built so that it can't break them. Don't weaken one to make a change easier.

1. **Never open, print or log a key.** That means `.env`, `.env.local` and any value of `ALPACA_API_KEY`, `ALPACA_SECRET_KEY`, `TIINGO_API_KEY`, `TELEGRAM_BOT_TOKEN` or `TELEGRAM_CHAT_ID`. `.env.example` is the template. Code may check that a key exists and what kind it is (`alpacaReady()`, `alpacaLiveKey()`, `tiingoReady()`), and take any trace of one out of text that leaves the server (`hideAlpacaKeys()`, `hideTiingoKey()`, `hideTelegram()`, each in the file that owns the key); it never returns one to the browser, puts one in an error message, or writes one to a record. The owner types keys into the hosting settings; never ask for one in a chat.
2. **Pretend money only.** The bot trades on one of two pretend accounts, and `src/lib/trading/broker.ts` is the one switch between them: Alpaca's paper account when its keys are saved, otherwise the practice account the app keeps itself (`practicecore.ts` holds its rules, `practice.ts` keeps it and fills it at Tiingo's prices), which works from countries Alpaca doesn't serve, Canada among them. `src/lib/trading/alpaca.ts` holds two addresses: Alpaca's market data and its paper-trading API. `tiingo.ts` only reads prices. Never add the real-money address, an option that selects it, an order path to any other broker, or a way around the check that refuses a real-money account's keys. Real-money trading would be a separate decision by the owner, made outside the code.
3. **Never change a live rule because of recent results.** A rule that is trading changes in three ways only, each decided before it started and each written to the log: its kill line, a quarterly repick the owner approves, or a rotation that passes its checks. Fixing a bug and re-running the tests is fine; altering a strategy rule without the owner's approval is not.
4. **One set of signals.** The backtest and the paper bot both read `src/lib/trading/signals.ts`. Don't copy a rule into the bot, and don't give either side its own version.
5. **Every step ends with a check and a fingerprint.** A step that produces a result also verifies something about it (a table, a chart or a test run) and saves a fingerprint of the result. Don't add a step without both.
6. **The locked test days are used once per strategy.** Results on them go through the ledger in `src/lib/trading/lab.ts` (`lockedOnce`), which hands back what was saved instead of testing again. A strategy is named by its rules and its funds and by nothing else: never put the first locked day or a money setting (starting money, cost, interest) into a ledger key, because changing that setting would then buy a second run. Each entry records the days and the money it ran with, and the screen says so when the settings have moved on. Rules, labels and picks are found on the training days only, and the look-ahead guards prove it. Two things read recent days by design, and neither may score or choose a strategy off the record. The quarterly repick checks its picks on the most recent year: the replay of it is a ledger entry, and a repick asked for by hand as of a day on or after the first locked day is written to the ledger (`repickAt`) before its answer is shown, with the same answer handed back if it's asked for again. The paper bot compares its own orders with the backtest's (its order check, and a practice run on a past date): that lines up orders and nothing more, and its result never feeds a choice of rules. Don't add a path that reads the locked days any other way.

### The paper bot

`src/lib/trading/bot.ts` runs it, `botplan.ts` holds its sums, and `src/components/trading/Harness.tsx` is its screen. What keeps it safe, and what its tests rely on:

- **It can't order twice.** An order's name comes from `orderName` (the bot's tag, the day it's for, the holding, the fund, the side), never from a random value. One the bot cancelled itself gets the next free name after it (`freshName`), which is the same answer every time. `placeOrder` looks the name up before sending. The evening's plan is saved before anything is sent, and one run happens at a time (`locked`).
- **It stops rather than guess.** The evening run settles what filled, then compares its books with the account (`reconcile`). If they differ it places nothing, says what differs and waits for the owner. Nothing in `settle` may send a sale or a stop order for more shares of a fund than the account holds: a paper account that can borrow would take that as selling short.
- **Stop and Pause take back what's queued.** Stop cancels the orders queued for the next open and puts back a stop order that came off for the night; Pause cancels the queued buys it holds back, and an evening run reads the pause again just before it sends. Whatever filled first is booked. Start, "Use the account's numbers" and Sell everything first book what the bot's own orders and stops did while nobody looked. Until the close on the day the orders were for, Pause and Start leave what the open left undone for the morning check to try again; Stop, after which no morning check comes, tells it at once and puts its stop order back, and so does any look made while the bot is off. An order counts as cancelled only once the broker says yes to the cancel or shows it gone: one the broker refused (it takes no cancels in the last two minutes before the open) goes ahead and is told as what it then does.
- **The limits come before the orders.** The daily-fall lines, the pause and the borrowing stop are worked out in `botplan.ts` before the plan is made, and they never stop a Core switch, an exit or a stop order.
- **An AI helper stays out.** The copilot reads the lab and switches its tabs. It reads through its `trading_lab` tool: `report.ts` puts the views the screens get into words and `reader.ts` loads them, with no key, Telegram token, chat or connect code in them and any trace of one taken out before they leave. That tool only reads: never give it, or anything else an AI helper calls, a way to act on the lab. Something new on the lab's screens belongs in the report too. Every panel carries `data-copilot-ignore`, so the copilot can't run a step, start the bot, pause it or send an order. Pause, Resume and Sell everything are the owner's buttons.
- **The practice account fills only from prices that came after the order.** An order for the open fills at the first minute's price; a stop order watches the minutes from when it was placed and fills at the first that reaches it; the cost goes into the fill price, borrowed money pays interest at each close, and a sale or stop for more shares than it holds is refused. A look brings it up to now from Tiingo before it answers, so a late look changes when a fill is seen, never what it is. Its rules are unit tested in `tests/trading-practice.test.ts`: change one only with its test.
- **Alerts.** The Telegram chat is learned with a code and kept in a saved record. Neither it nor the token is shown, printed or logged. Something that needs a look is told once a day a line, under whichever heading finds it first (`alertTrouble`).
- **Time.** Anything about market time asks `nowMs()` in `clock.ts` and works in New York time. The run lock and the Telegram code's freshness use the real clock.

### My Settings

The defaults in `src/lib/trading/types.ts` (the owner can change them on the Trading lab's Architecture tab):

- Bars: daily, adjusted for splits and dividends, from Tiingo when its key is saved, otherwise from Alpaca's market data.
- Study tickers: 23 widely traded funds and Bitcoin (Bitcoin is studied, never traded).
- Growth-fund candidates for the Core: SPY, QQQ, IWM, DIA.
- Safe-fund candidates for the Core: cash, SHY, IEF, TLT, GLD.
- Starting money: $100,000 (pretend).
- Windows: training 2022 to 2024; locked test from 2025 to the newest day.
- Costs: 0.05% on each buy and each sell (0.10% for a round trip), plus 6.5% a year on borrowed money.
