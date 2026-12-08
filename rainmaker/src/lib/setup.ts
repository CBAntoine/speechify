// What this app is connected to, what isn't, and plain steps to fix each:
// the Setup screen (/setup) and the "Finish setting up" card on Today. Pure:
// it takes the facts (which services are connected, a few profile fields)
// and returns the list, so the server and the browser share it and it's
// unit tested.
//
// This is the one place in the app that names the settings the owner types
// into Vercel, each next to a Copy button. Everywhere else says what's
// missing in plain words and links here (see NEEDS below).

import { blockedClause, blockedLabel, blockedLink, CLAUDE_KEYS_URL, type ClaudeBlock } from "./claude/blocked.ts";

export const SETUP_IDS = ["agency", "password", "storage", "claude", "voice", "payments", "schedule", "email"] as const;
export type SetupId = (typeof SETUP_IDS)[number];
/** Extras listed in Settings → Advanced rather than on the Setup screen. */
export type ExtraId = "places" | "reddit" | "pexels" | "grok" | "firecrawl" | "youtube" | "tiingo" | "alpaca" | "telegram";

/** Items the owner may skip: the app works without them. */
export const OPTIONAL: readonly SetupId[] = ["schedule", "email"];

export interface SetupFacts {
  profile: { agencyName: string; ownerName: string; email: string };
  claude: boolean;
  elevenlabs: boolean;
  /** Who does the AI work (Settings). Claude by default. */
  brain?: "claude" | "elevenlabs";
  /** Claude is connected but can't work right now (out of credits, key refused): why. */
  claudeDown?: ClaudeBlock;
  /** The ElevenLabs agent is doing Claude's jobs meanwhile. */
  claudeCovered?: boolean;
  stripe: boolean;
  stripeMode: "test" | "live" | null;
  paypal: boolean;
  paypalMode: "sandbox" | "live";
  /** Gmail: whether the Google keys are in the hosting, and whether the owner connected their Gmail. */
  gmail: { keys: boolean; connected: boolean; error?: string };
  /** Where Google sends the owner back after they say yes: it goes in the Google Cloud form. */
  gmailCallback?: string;
  /** The hosting's own once-a-day schedule can start Autopilot (its secret is set). */
  cron: boolean;
  autopilotOn: boolean;
  /** The checks that keep the app working while it's closed. Left out: none have arrived. */
  background?: BackgroundFacts;
  passwordSet: boolean;
  /** Data is kept in a database, not on a server's disk that's wiped. */
  storageSaved: boolean;
  /** Optional items the owner chose to skip. */
  skipped: readonly string[];
}

/** The checks an outside scheduler sends so the app works while it's closed (lib/background). */
export interface BackgroundFacts {
  /** The private address the scheduler calls. Missing when there's no database to make its key from. */
  address?: string;
  /** never: no check has arrived. on: they're arriving. often: arriving too often. stopped: they were, and aren't now. */
  state: "never" | "on" | "often" | "stopped";
  /** When the last one arrived: "12 minutes ago". */
  last?: string;
  /** About how many minutes apart they arrive. */
  everyMin?: number;
  /** The address carries the host's pass for automated callers (see hostPassSteps). */
  pass?: boolean;
}

export interface SetupStep {
  text: string;
  link?: { label: string; href: string };
  /** A value to put on the clipboard with one tap. */
  copy?: { label: string; value: string };
}

export interface SetupItem {
  id: SetupId | ExtraId;
  title: string;
  /** What it switches on, in a sentence. */
  why: string;
  done: boolean;
  optional: boolean;
  skipped: boolean;
  /** A word or two: "Connected", "Test mode", "Not connected". */
  status: string;
  steps: SetupStep[];
  /** A screen in this app that does the job. */
  action?: { label: string; href: string };
}

// Vercel dashboard links. [team] and [project] make Vercel ask which one, the
// same way Vercel's own docs link into a project.
const vercelPage = (path: string, title: string) => `https://vercel.com/d?to=${encodeURIComponent(`/[team]/[project]${path}`)}&title=${encodeURIComponent(title)}`;
export const VERCEL = {
  project: vercelPage("", "Open your app in Vercel"),
  settings: vercelPage("/settings/environment-variables", "Open your app's settings"),
  protection: vercelPage("/settings/deployment-protection", "Open your app's protection settings"),
  deployments: vercelPage("/deployments", "Open Deployments"),
  stripeMarketplace: "https://vercel.com/marketplace/stripe",
  stripeConnection: `https://vercel.com/d?to=${encodeURIComponent("/[team]/~/integrations/stripe")}&title=${encodeURIComponent("Open your Stripe connection")}`,
} as const;

/** The free scheduler that wakes the app while it's closed. */
export const SCHEDULER = {
  signup: "https://console.cron-job.org/signup",
  console: "https://console.cron-job.org/",
  /** What its "Every" list should be set to, in minutes. */
  everyMin: 30,
} as const;

/** Google Cloud pages for connecting Gmail and YouTube. */
export const GOOGLE = {
  gmailApi: "https://console.cloud.google.com/apis/library/gmail.googleapis.com",
  youtubeApi: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
  personalClient: "https://console.cloud.google.com/auth/overview/personal",
} as const;

const REDEPLOY: SetupStep = {
  text: "Redeploy so the app picks it up: open Deployments, tap ⋯ next to the newest one, then Redeploy.",
  link: { label: "Open Deployments", href: VERCEL.deployments },
};

/** The steps to add one setting in Vercel: open settings, the name (copyable), the value. */
function addSetting(name: string, value: string): SetupStep[] {
  return [
    { text: "Open your app's settings in Vercel and tap Add.", link: { label: "Open settings in Vercel", href: VERCEL.settings } },
    { text: `For the name, enter ${name}. ${value} Then tap Save.`, copy: { label: "Copy name", value: name } },
  ];
}

/**
 * Making the Google keys: the sign-in client, the address Google sends the
 * owner back to, and the two settings. One set serves Gmail and YouTube.
 */
function googleKeySteps(callback: string): SetupStep[] {
  return [
    { text: "Open Google Auth Platform for personal use and tap Get started. Choose Personal use, then create a client of the type Web application, named Rainmaker.", link: { label: "Open Google Auth Platform", href: GOOGLE.personalClient } },
    { text: `Under Authorized redirect URIs, tap Add URI and paste this address: ${callback}`, copy: { label: "Copy address", value: callback } },
    { text: "Tap Create. Copy the Client ID and the Client secret it shows (the secret is shown only once)." },
    ...addSetting("GOOGLE_CLIENT_ID", "For the value, paste the Client ID."),
    ...addSetting("GOOGLE_CLIENT_SECRET", "For the value, paste the Client secret."),
    REDEPLOY,
  ];
}

const CALLBACK_EXAMPLE = "https://your-app.vercel.app/api/mail/google/callback";

const DEFAULT_AGENCY = "Your Agency";

/** "Keep working while the app is closed": what it says and what's left to do, from whether checks are arriving. */
function backgroundItem(f: SetupFacts): Pick<SetupItem, "why" | "done" | "status" | "steps"> {
  const bg = f.background ?? { state: "never" as const };
  const last = bg.last ? ` The last check came ${bg.last}.` : "";
  const copyAddress = bg.address ? { copy: { label: "Copy address", value: bg.address } } : {};
  const autopilotOff: SetupStep[] = f.autopilotOn
    ? []
    : [{ text: "Autopilot is off, so mornings only onboard paid orders and draft the follow-ups that are due. Turn it on to have it find new clients too.", link: { label: "Open Autopilot", href: "/autopilot" } }];

  if (bg.state === "on") {
    return {
      why: `Emails go out on time, replies come in, and the morning jobs run and the daily video is made, even with Rainmaker closed on every device.${last}`,
      done: true,
      status: "On",
      steps: [],
    };
  }
  if (bg.state === "often") {
    return {
      why: `Checks are arriving about every ${bg.everyMin ?? "few"} minutes, which is more often than it needs. Each one wakes your database, and a free database only has so many hours a month: if they run out, the app stops until the next month.`,
      done: false,
      status: "Checking too often",
      steps: [{ text: `Sign in to cron-job.org, open the Rainmaker job, change Every to ${SCHEDULER.everyMin} minutes and save.`, link: { label: "Open cron-job.org", href: SCHEDULER.console } }],
    };
  }
  if (bg.state === "stopped") {
    return {
      why: `Checks were arriving and have stopped.${last} Until they start again, scheduled emails and the morning jobs wait until you open the app.`,
      done: false,
      status: "Stopped",
      steps: [
        { text: "Sign in to cron-job.org and open the Rainmaker job. If it's switched off, switch it back on: the service switches a job off after it fails many times in a row.", link: { label: "Open cron-job.org", href: SCHEDULER.console } },
        { text: "Check its URL is still your app's private address (paste it in again to be sure), tap Test run, then save.", ...copyAddress },
        ...(bg.pass ? [] : hostPassSteps()),
      ],
    };
  }
  const waiting = f.cron
    ? "Autopilot already starts each morning, but scheduled emails, follow-ups and newsletters only go out while Rainmaker is open, and the daily video is only made then too."
    : "Until then, scheduled emails, follow-ups, newsletters, Autopilot's morning run and the daily video wait until you open the app.";
  return {
    why: `A free service wakes Rainmaker every half hour, so emails go out on time, replies come in, Autopilot runs each morning and the daily video is made, even with the app closed on every device. ${waiting}`,
    done: false,
    status: f.cron ? "Mornings only" : "Not set up yet",
    steps: bg.address
      ? [
          { text: "Make a free account at cron-job.org. It asks for your name, an email and a password, and no card.", link: { label: "Open cron-job.org", href: SCHEDULER.signup } },
          { text: "Signed in, tap Create cronjob. For Title, type Rainmaker. For URL, paste your app's private address. Keep it to yourself: it's what lets the service wake your app.", ...copyAddress },
          { text: `Under Execution schedule, set Every to ${SCHEDULER.everyMin} minutes. More often isn't better: each check wakes your database, and a free one only has so many hours a month.` },
          { text: "Tap Test run. It should come back as successful (200 OK). Then tap Create." },
          { text: "That's all. Open this page again: it shows On as soon as a check has arrived, and the test run counts as one." },
          ...(bg.pass ? [] : hostPassSteps()),
          ...autopilotOff,
        ]
      : [{ text: "First give your data somewhere safe to live (Somewhere safe for your data, above). The private address is made from it.", link: { label: "See that step", href: "/setup#storage" } }],
  };
}

/** For when the scheduler is turned away at the host's front door: Vercel's own pass for automated callers. */
function hostPassSteps(): SetupStep[] {
  return [
    {
      text: "Only if the test run comes back with 403 or 429: Vercel is stopping the service at its front door. Open your app's protection settings in Vercel, find Protection Bypass for Automation, add a secret and save. Then redeploy (Deployments → ⋯ → Redeploy), copy the address above again (it's longer now) and paste it over the old one in cron-job.org.",
      link: { label: "Open protection settings", href: VERCEL.protection },
    },
  ];
}

/** Claude is connected but can't work: how to fix it, how to check, and the other way out. */
function claudeDownSteps(down: ClaudeBlock, f: SetupFacts): SetupStep[] {
  const fix: SetupStep[] =
    down === "key"
      ? [
          { text: "Create a new key in the Claude Console: API keys → Create key.", link: { label: "Open Claude Console", href: CLAUDE_KEYS_URL } },
          ...addSetting("ANTHROPIC_API_KEY", "If it's already in the list, tap it and choose Edit instead. For the value, paste the new key."),
          REDEPLOY,
        ]
      : down === "limit"
        ? [{ text: "Raise the spending limit in the Claude Console, or wait until it resets.", link: blockedLink(down) }]
        : down === "access"
          ? [{ text: "In the Claude Console, check what this key is allowed to do, or create a new key for this app.", link: blockedLink(down) }]
          : [{ text: "Add credits in the Claude Console, under Billing.", link: blockedLink(down) }];
  const otherWay = f.claudeCovered
    ? "Or keep your ElevenLabs agent for good: in Settings → Who does the AI work, pick Your ElevenLabs agent."
    : f.elevenlabs
      ? "Or let your ElevenLabs agent do the AI work instead: in Settings → Who does the AI work, pick Your ElevenLabs agent."
      : "Or connect ElevenLabs (the next item) and your agent can do the AI work instead.";
  return [...fix, { text: "Then open Settings → Who does the AI work and tap Check Claude again." }, { text: otherWay }];
}

export function setupItems(f: SetupFacts): SetupItem[] {
  const skipped = (id: SetupId) => OPTIONAL.includes(id) && f.skipped.includes(id);
  const item = (x: Omit<SetupItem, "optional" | "skipped"> & { id: SetupId }): SetupItem => ({ ...x, optional: OPTIONAL.includes(x.id), skipped: !x.done && skipped(x.id) });

  const agencyDone = Boolean(f.profile.agencyName.trim() && f.profile.agencyName.trim() !== DEFAULT_AGENCY && f.profile.ownerName.trim() && f.profile.email.trim());
  const live = (f.stripe && f.stripeMode === "live") || (f.paypal && f.paypalMode === "live");
  const paying = f.stripe || f.paypal;
  const gmailDone = f.gmail.keys && f.gmail.connected && !f.gmail.error;
  const callback = f.gmailCallback || CALLBACK_EXAMPLE;
  // With the ElevenLabs agent doing the AI work, Claude only adds web research.
  const eleven = f.brain === "elevenlabs";
  const claudeSpare = eleven && !f.claude;
  // Connected, but it can't work: out of credits, over its spending limit, or its key refused.
  const down = f.claude && !eleven ? f.claudeDown : undefined;

  return [
    item({
      id: "agency",
      title: "Your agency details",
      why: "Your emails, ads and store use your agency's name, your name and your email.",
      done: agencyDone,
      status: agencyDone ? "Filled in" : "Not filled in",
      steps: agencyDone ? [] : [{ text: "Fill in your agency's name, your name and the email replies should go to, then tap Save." }],
      action: { label: "Open Settings", href: "/settings" },
    }),
    item({
      id: "password",
      title: "A password on your app",
      why: "So nobody else can open your clients, your prices or your AI accounts.",
      done: f.passwordSet,
      status: f.passwordSet ? "On" : "Off",
      steps: f.passwordSet ? [] : [...addSetting("APP_PASSWORD", "For the value, enter the password you want to sign in with."), REDEPLOY],
    }),
    item({
      id: "storage",
      title: "Somewhere safe for your data",
      why: "Without a database, the app forgets your leads and orders whenever its server restarts.",
      done: f.storageSaved,
      status: f.storageSaved ? "Saved in your database" : "Not saved",
      steps: f.storageSaved
        ? []
        : [{ text: "Open your app in Vercel, then Storage → Create Database → Neon, and connect it to this app.", link: { label: "Open your app in Vercel", href: VERCEL.project } }, REDEPLOY],
    }),
    item({
      id: "claude",
      title: "AI writing and research (Claude)",
      why: down
        ? f.claudeCovered
          ? `${blockedClause(down)}, so your ElevenLabs agent is doing the AI work for now, using your ElevenLabs credits. Claude takes it back by itself once it can.`
          : `${blockedClause(down)}, so writing, research and your agents can't run until that's fixed.`
        : claudeSpare
          ? "Your ElevenLabs agent does the AI work (Settings → Who does the AI work), so Claude is only needed for web research."
          : eleven
            ? "Researches businesses on the web. Your ElevenLabs agent does the writing and runs your agents, as picked in Settings."
            : "Writes your ads, emails and follow-ups, researches businesses and runs your agents.",
      done: (f.claude && !down) || claudeSpare,
      status: down ? blockedLabel(down) : f.claude ? "Connected" : claudeSpare ? "Not needed" : "Not connected",
      steps: down
        ? claudeDownSteps(down, f)
        : f.claude || claudeSpare
          ? []
          : [{ text: "Create a key in the Claude Console: API keys → Create key.", link: { label: "Open Claude Console", href: CLAUDE_KEYS_URL } }, ...addSetting("ANTHROPIC_API_KEY", "For the value, paste the key."), REDEPLOY],
      ...(down ? { action: { label: "Open Settings", href: "/settings#ai" } } : {}),
    }),
    item({
      id: "voice",
      title: "Voices and AI assistants (ElevenLabs)",
      why: eleven
        ? "Does the AI work, as picked in Settings: writing, your agents and the Autopilot. Also powers your store's sales assistant, the copilot's voice, demo receptionists, voiceovers and ad art."
        : "Powers your store's sales assistant, the copilot's voice, demo receptionists, voiceovers and ad art.",
      done: f.elevenlabs,
      status: f.elevenlabs ? "Connected" : "Not connected",
      steps: f.elevenlabs
        ? []
        : [
            { text: "Create a key in ElevenLabs: Developers → API keys, with Agents access switched on.", link: { label: "Open ElevenLabs", href: "https://elevenlabs.io/app/developers/api-keys" } },
            ...addSetting("ELEVENLABS_API_KEY", "For the value, paste the key."),
            REDEPLOY,
          ],
    }),
    item({
      id: "payments",
      title: paying ? "Take real payments" : "Take payments",
      why: live
        ? "Your store charges cards, and Sales updates itself."
        : paying
          ? "Your store is in test mode: checkout works with test cards only, and no real money moves."
          : "So your store can charge cards. Until then, it takes buyers' details and gives you a callback task instead.",
      done: live,
      status: live ? "Live" : paying ? "Test mode" : "Not connected",
      steps: live
        ? []
        : paying
          ? [
              { text: "Create your Stripe account and finish its activation: your business details and the bank account for payouts.", link: { label: "Open Stripe", href: "https://dashboard.stripe.com/register" } },
              { text: "Open your Stripe connection in Vercel, tap Install → Import Existing Stripe Account, sign in to Stripe, then connect this app.", link: { label: "Open Stripe in Vercel", href: VERCEL.stripeConnection } },
              REDEPLOY,
              { text: "That's it. Rainmaker reconnects Stripe's updates by itself, and the test banner on your store goes away." },
            ]
          : [
              { text: "Open Stripe on Vercel and tap Install. It makes a free test account, so nothing is charged yet.", link: { label: "Open Stripe on Vercel", href: VERCEL.stripeMarketplace } },
              { text: "Tap Projects → Connect Project and pick this app." },
              REDEPLOY,
              {
                text: "Try it: buy something on your store with the card 4242 4242 4242 4242, any future date and any three digits. It shows in Money → Sales with a Test tag and isn't counted.",
                copy: { label: "Copy card number", value: "4242424242424242" },
              },
            ],
      action: { label: "Open Store & pricing", href: "/sell" },
    }),
    item({ id: "schedule", title: "Keep working while the app is closed", ...backgroundItem(f) }),
    item({
      id: "email",
      title: "Send email from your Gmail",
      why: "Emails, follow-ups and newsletters go out from your own Gmail, and replies, bounces and unsubscribes come back into Rainmaker by themselves. Until then, each email opens in your email app and you tap send.",
      done: gmailDone,
      status: gmailDone ? "Connected" : f.gmail.error ? "Needs reconnecting" : f.gmail.keys ? "Not connected" : "Using your email app",
      steps: gmailDone
        ? []
        : f.gmail.keys
          ? [
              ...(f.gmail.error ? [{ text: `Gmail stopped accepting Rainmaker: ${f.gmail.error}` }] : []),
              { text: "Open Email and tap Connect Gmail. Sign in with the Gmail you send from and tap Allow.", link: { label: "Open Email", href: "/email" } },
            ]
          : [
              { text: "Sign in to Google Cloud with the Gmail you'll send from (make a project called Rainmaker if it asks), then tap Enable on the Gmail API.", link: { label: "Open the Gmail API", href: GOOGLE.gmailApi } },
              ...googleKeySteps(callback),
              { text: "Then open Email in Rainmaker and tap Connect Gmail.", link: { label: "Open Email", href: "/email" } },
            ],
      action: gmailDone ? { label: "Open Email", href: "/email" } : undefined,
    }),
  ];
}

/** YouTube, as Settings → Advanced needs it: whether the Google keys are in, and which channel is connected. */
export interface YouTubeFacts {
  keys: boolean;
  connected: boolean;
  /** The connected channel's name. */
  channel?: string;
  /** Google stopped accepting the connection: why. */
  error?: string;
  /** Where Google sends the owner back: it goes in the Google Cloud form. */
  callback?: string;
}

function youtubeItem(y: YouTubeFacts): Omit<SetupItem, "optional" | "skipped"> {
  const done = y.keys && y.connected && !y.error;
  const enable: SetupStep = { text: "", link: { label: "Open YouTube Data API v3", href: GOOGLE.youtubeApi } };
  const connect: SetupStep = {
    text: "Open Faceless videos and tap Connect YouTube. Sign in with the Google account that owns the channel, tick every box Google shows and tap Allow.",
    link: { label: "Open Faceless videos", href: "/faceless" },
  };
  return {
    id: "youtube",
    title: "Post videos to YouTube",
    why: done
      ? `A finished Faceless video goes to ${y.channel || "your channel"} with one tap, and the daily video waits there for your OK. Free: Google allows about 100 uploads a day.`
      : "A finished Faceless video goes straight to your YouTube channel with one tap, and the daily video waits for your OK. Free: it uses Google's own YouTube access, which allows about 100 uploads a day. Until then, save each video and upload it by hand.",
    done,
    status: done ? "Connected" : y.error ? "Needs reconnecting" : y.keys ? "Not connected" : "Posting by hand",
    steps: done
      ? []
      : y.keys
        ? [
            ...(y.error ? [{ text: `YouTube stopped accepting Rainmaker: ${y.error}` }] : []),
            { ...enable, text: "In Google Cloud, pick the Rainmaker project you made for Gmail (top of the page), then tap Enable on YouTube Data API v3." },
            connect,
            { text: "Google only lets the account that made the Google Cloud project sign in, so the channel has to belong to that same Google account. For most people that's also the Gmail they send from." },
          ]
        : [
            { ...enable, text: "Sign in to Google Cloud with the Google account that owns your channel (make a project called Rainmaker if it asks), then tap Enable on YouTube Data API v3." },
            ...googleKeySteps(y.callback || CALLBACK_EXAMPLE),
            { ...connect, text: `Then ${connect.text.charAt(0).toLowerCase()}${connect.text.slice(1)}` },
            { text: "These are the same Google keys Gmail uses. If your channel and your Gmail are one Google account, sending email only needs the Gmail API switched on and Connect Gmail tapped (Setup has the steps)." },
          ],
  };
}

export interface TiingoFacts {
  /** Its key is in the hosting's settings. */
  ready: boolean;
}

export const TIINGO = {
  home: "https://www.tiingo.com/",
  token: "https://www.tiingo.com/account/api/token",
} as const;

/** Connecting the Trading lab's prices, which its built-in practice account needs too. The lab's own screen shows these steps as well. */
export function tiingoItem(t: TiingoFacts): Omit<SetupItem, "optional" | "skipped"> {
  return {
    id: "tiingo",
    title: "Trading lab: prices and the practice account (Tiingo)",
    why: "Tiingo gives the Trading lab its prices: each fund's daily prices for the research, and the minute-by-minute prices the practice account built into Rainmaker fills its pretend orders at. It's free, needs no card, and takes sign-ups from any country, Canada included. The free plan allows 50 requests an hour and 1,000 a day, and a price download uses one for each fund on your list. Its prices are for your own use, so the lab never shows them to anyone else. The token goes straight from Tiingo into your hosting's settings: don't type it into a chat, and Rainmaker never shows, prints or logs it.",
    done: t.ready,
    status: t.ready ? "Connected" : "Not connected",
    steps: t.ready
      ? []
      : [
          { text: "Make a free Tiingo account: open Tiingo, tap Sign-up and fill in the short form. No card is needed. If Tiingo emails you a link to confirm your address, tap it.", link: { label: "Open Tiingo", href: TIINGO.home } },
          { text: "Signed in, open your API token page and copy the token: one long line of letters and numbers. Anyone who has it can use up your Tiingo allowance, so treat it like a password.", link: { label: "Open your Tiingo token", href: TIINGO.token } },
          ...addSetting("TIINGO_API_KEY", "For the value, paste the token. If Vercel shows a Sensitive switch, turn it on: the value can't be read back afterwards."),
          REDEPLOY,
        ],
    action: t.ready ? { label: "Open the Trading lab", href: "/trading" } : undefined,
  };
}

export interface AlpacaFacts {
  /** Both keys are in the hosting's settings. */
  ready: boolean;
  /** The key belongs to a real-money account, which the Trading lab refuses. */
  live: boolean;
}

export const ALPACA = {
  signup: "https://app.alpaca.markets/signup",
  dashboard: "https://app.alpaca.markets/dashboard/overview",
} as const;

/** Connecting the Trading lab's paper account. The lab's own screen shows these steps too. */
export function alpacaItem(a: AlpacaFacts): Omit<SetupItem, "optional" | "skipped"> {
  const keySteps: SetupStep[] = [
    { text: "In Alpaca's dashboard, use the account switcher in the top-left corner to choose Paper Trading.", link: { label: "Open Alpaca's dashboard", href: ALPACA.dashboard } },
    { text: "On the Home page, find API Keys on the right and tap Generate New Keys. It shows a Key and a Secret. The Secret is shown only once, so keep that window open for the next steps." },
    ...addSetting("ALPACA_API_KEY", "For the value, paste the Key (a paper account's Key starts with PK). If Vercel shows a Sensitive switch, turn it on: the value can't be read back afterwards."),
    ...addSetting("ALPACA_SECRET_KEY", "For the value, paste the Secret, with Sensitive on again."),
    REDEPLOY,
  ];
  return {
    id: "alpaca",
    title: "Trading lab: an Alpaca paper account",
    why: "Instead of the practice account built into Rainmaker, the paper bot can trade on an Alpaca paper account: pretend money, real prices, no card and nothing to fund. Alpaca doesn't open accounts in every country (it doesn't in Canada), so skip this if it won't take yours: Tiingo and the practice account do the same job from anywhere. When Tiingo isn't connected, Alpaca gives the lab its prices too. Only a paper account's keys are accepted, so nothing here can place a real-money order. The keys go straight from Alpaca into your hosting's settings: don't type them into a chat, and Rainmaker never shows, prints or logs them.",
    done: a.ready && !a.live,
    status: a.live ? "Real-money keys: not accepted" : a.ready ? "Connected" : "Not connected",
    steps: a.live
      ? [{ text: "The keys saved here are for a real-money account. The Trading lab won't use them. Delete both to use the practice account instead, or make paper keys and put them in place of both values:" }, ...keySteps]
      : a.ready
        ? []
        : [{ text: "Make a free Alpaca account, if Alpaca takes sign-ups from your country. It asks for an email and a password; you don't need to open or fund a real-money account.", link: { label: "Open Alpaca sign-up", href: ALPACA.signup } }, ...keySteps],
    action: a.ready && !a.live ? { label: "Open the Trading lab", href: "/trading" } : undefined,
  };
}

export interface TelegramFacts {
  /** The bot's token is in the hosting's settings. */
  token: boolean;
  /** A chat is connected, so alerts have somewhere to go. */
  chat: boolean;
}

export const TELEGRAM = {
  botfather: "https://t.me/BotFather",
  /** Where the chat is connected, once the token is saved. */
  connect: "/trading?tab=harness#step-alerts",
} as const;

/** Alerts from the Trading lab's paper bot, on the owner's Telegram. The lab's own screen shows these steps too. */
export function telegramItem(t: TelegramFacts): Omit<SetupItem, "optional" | "skipped"> {
  const connect: SetupStep = {
    text: "Open the Trading lab's Harness tab and find Alerts on Telegram. Tap Get a code, send that code to your bot in Telegram, then tap Connect. That's how Rainmaker learns which chat is yours.",
    link: { label: "Open the Trading lab", href: TELEGRAM.connect },
  };
  return {
    id: "telegram",
    title: "Trading lab: alerts on Telegram",
    why: "The paper bot can message you on Telegram: what its evening run ordered, what filled in the morning, and straight away when something stops it or a run is missed. You can skip this: everything it would send is on the Trading lab's screen too. The bot's token goes straight from Telegram into your hosting's settings: don't type it into a chat, and Rainmaker never shows, prints or logs it.",
    done: t.token && t.chat,
    status: t.token && t.chat ? "Connected" : t.token ? "Token saved, chat not connected" : "Not connected",
    steps:
      t.token && t.chat
        ? []
        : t.token
          ? [connect]
          : [
              { text: "In Telegram, open a chat with BotFather (the one with the blue tick) and send it /newbot. It asks for a name, such as Rainmaker alerts, and then a username that ends in bot.", link: { label: "Open BotFather", href: TELEGRAM.botfather }, copy: { label: "Copy /newbot", value: "/newbot" } },
              { text: "BotFather answers with a token: one long line of numbers and letters with a colon in it. Copy it. Anyone who has it can send messages as your bot, so treat it like a password." },
              ...addSetting("TELEGRAM_BOT_TOKEN", "For the value, paste the token. If Vercel shows a Sensitive switch, turn it on."),
              REDEPLOY,
              { ...connect, text: `Then ${connect.text.charAt(0).toLowerCase()}${connect.text.slice(1)}` },
            ],
    action: t.token && t.chat ? { label: "Open the Trading lab", href: "/trading?tab=harness" } : undefined,
  };
}

/** Extras that aren't part of setting up: Settings → Advanced shows them. */
export function extraItems(f: { places: boolean; redditOfficial: boolean; pexels: boolean; grok: boolean; firecrawl?: boolean; youtube?: YouTubeFacts; tiingo?: TiingoFacts; alpaca?: AlpacaFacts; telegram?: TelegramFacts }): SetupItem[] {
  const extra = (x: Omit<SetupItem, "optional" | "skipped">): SetupItem => ({ ...x, optional: true, skipped: false });
  return [
    extra({
      id: "places",
      title: "Google Maps in Find clients",
      why: "Searches Google Maps, which lists tradespeople the free map has few of, and shows Google's ratings and review counts. Google lets an app keep a business's ID and nothing else, so a business you save keeps that ID plus what its own website says (name, phone, email); its Google listing shows again, fresh, when you open the lead. Google asks for billing details, and includes about 1,000 free searches and 1,000 free look-ups of a saved lead's listing a month.",
      done: f.places,
      status: f.places ? "Connected" : "Using the free map",
      steps: f.places
        ? []
        : [
            { text: "In Google Cloud, switch on Places API (New).", link: { label: "Open Google Cloud", href: "https://console.cloud.google.com/apis/library/places.googleapis.com" } },
            { text: "Open Credentials, create an API key, and limit it to Places API (New).", link: { label: "Open Credentials", href: "https://console.cloud.google.com/apis/credentials" } },
            ...addSetting("GOOGLE_PLACES_API_KEY", "For the value, paste the key."),
            REDEPLOY,
          ],
    }),
    extra({
      id: "reddit",
      title: "Reddit's official access",
      why: "Reddit buyers reads Reddit's public feed. If Reddit starts blocking it, its official access keeps the scan working.",
      done: f.redditOfficial,
      status: f.redditOfficial ? "Connected" : "Using the public feed",
      steps: f.redditOfficial
        ? []
        : [
            { text: "Signed in to Reddit, create an app and choose “script”.", link: { label: "Open Reddit apps", href: "https://www.reddit.com/prefs/apps" } },
            ...addSetting("REDDIT_CLIENT_ID", "For the value, paste the code shown under the app's name."),
            ...addSetting("REDDIT_CLIENT_SECRET", "For the value, paste the app's secret."),
            REDEPLOY,
          ],
    }),
    extra({
      id: "pexels",
      title: "Free stock photos for Faceless videos",
      why: "Lets Faceless videos use free photos from Pexels instead of AI pictures. Pexels is free and needs no card.",
      done: f.pexels,
      status: f.pexels ? "Connected" : "Not connected",
      steps: f.pexels
        ? []
        : [
            { text: "Make a free Pexels account, then open Pexels API, tap Your API Key and fill in the short form.", link: { label: "Open Pexels API", href: "https://www.pexels.com/api/" } },
            ...addSetting("PEXELS_API_KEY", "For the value, paste the key Pexels shows you."),
            REDEPLOY,
          ],
    }),
    extra({
      id: "grok",
      title: "Animated Faceless videos (Grok)",
      why: "Lets Faceless videos use a moving, animated clip for every scene, made by xAI's Grok. Paid by the second from your xAI account: about US$1.80 for a one-minute Short.",
      done: f.grok,
      status: f.grok ? "Connected" : "Not connected",
      steps: f.grok
        ? []
        : [
            { text: "Sign in to the xAI Console and add credits under Billing (US$10 makes about five Shorts).", link: { label: "Open xAI Console", href: "https://console.x.ai" } },
            { text: "Open API Keys, tap Create API key, name it Rainmaker and copy the key. It's shown only once." },
            ...addSetting("XAI_API_KEY", "For the value, paste the key."),
            REDEPLOY,
          ],
    }),
    ...(f.youtube ? [extra(youtubeItem(f.youtube))] : []),
    extra({
      id: "firecrawl",
      title: "Find more emails (Firecrawl)",
      why: "Finds business email addresses Rainmaker's own reader misses: on websites built with JavaScript, and with a web search when their site has none. Agents use it for web research too when Claude's isn't on. Each page read uses one Firecrawl credit; it has a free allowance to start.",
      done: Boolean(f.firecrawl),
      status: f.firecrawl ? "Connected" : "Using Rainmaker's own reader",
      steps: f.firecrawl
        ? []
        : [
            { text: "Make a Firecrawl account (sign in with Google works), then open API Keys and copy your key. It starts with fc-.", link: { label: "Open Firecrawl", href: "https://www.firecrawl.dev/app/api-keys" } },
            ...addSetting("FIRECRAWL_API_KEY", "For the value, paste the key."),
            REDEPLOY,
          ],
    }),
    ...(f.tiingo ? [extra(tiingoItem(f.tiingo))] : []),
    ...(f.alpaca ? [extra(alpacaItem(f.alpaca))] : []),
    ...(f.telegram ? [extra(telegramItem(f.telegram))] : []),
  ];
}

export interface SetupSummary {
  done: number;
  total: number;
  /** Still to do and not skipped: what Today shows, most important first. */
  left: SetupItem[];
}

export function setupSummary(items: SetupItem[]): SetupSummary {
  return { done: items.filter((i) => i.done).length, total: items.length, left: items.filter((i) => !i.done && !i.skipped) };
}

// ── "Needs …" lines for the rest of the app ─────────────────────────────

export type Need = "claude" | "elevenlabs" | "email" | "payments" | "paypal" | "reddit" | "places" | "pexels" | "grok" | "firecrawl" | "youtube";

export const NEEDS: Record<Need, { name: string; anchor: SetupId | "advanced"; plural?: boolean }> = {
  claude: { name: "Claude", anchor: "claude" },
  elevenlabs: { name: "ElevenLabs", anchor: "voice" },
  email: { name: "Gmail", anchor: "email" },
  payments: { name: "card payments", anchor: "payments", plural: true },
  paypal: { name: "PayPal", anchor: "payments" },
  reddit: { name: "Reddit's official access", anchor: "advanced" },
  places: { name: "Google Maps", anchor: "advanced" },
  pexels: { name: "Pexels", anchor: "advanced" },
  grok: { name: "Grok (xAI)", anchor: "advanced" },
  firecrawl: { name: "Firecrawl", anchor: "advanced" },
  youtube: { name: "YouTube", anchor: "advanced" },
};

/** Where to fix it: the Setup screen, or Settings → Advanced for the extras. */
export function needHref(n: Need): string {
  const a = NEEDS[n].anchor;
  return a === "advanced" ? "/settings#advanced" : `/setup#${a}`;
}

/** A plain sentence for an error message: "ElevenLabs isn't connected yet. Setup in Rainmaker shows how." */
export function notConnected(n: Need, what?: string): string {
  const { name, plural } = NEEDS[n];
  const subject = name.charAt(0).toUpperCase() + name.slice(1);
  const where = NEEDS[n].anchor === "advanced" ? "Settings → Advanced in Rainmaker" : "Setup in Rainmaker";
  const isnt = plural ? "aren't" : "isn't";
  return `${what ? `${what} needs ${name}, which ${isnt}` : `${subject} ${isnt}`} connected yet. ${where} shows how.`;
}
