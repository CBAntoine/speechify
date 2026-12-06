import type { RedditConfig } from "./reddit/intent.ts";
import type { MailState } from "./mail/types.ts";
import type { ClaudeDown } from "./brain-words.ts";

// Shared data model. Kept free of runtime imports so tests can load it with
// Node's type stripping.

export type Stage = "new" | "contacted" | "replied" | "meeting" | "proposal" | "won" | "lost";

export const STAGES: { id: Stage; label: string; hint: string }[] = [
  { id: "new", label: "New", hint: "Found, not contacted yet" },
  { id: "contacted", label: "Contacted", hint: "First touch sent" },
  { id: "replied", label: "Replied", hint: "They answered" },
  { id: "meeting", label: "Meeting", hint: "Call or demo booked" },
  { id: "proposal", label: "Proposal", hint: "Offer sent" },
  { id: "won", label: "Won", hint: "Paying client" },
  { id: "lost", label: "Lost", hint: "Not now" },
];

export type LeadSource = "google_places" | "openstreetmap" | "open_data" | "web" | "manual" | "agent" | "sample" | "store" | "reddit";

export type Severity = "high" | "medium" | "low" | "info";

/** One finding about a prospect, written as something you can sell. */
export interface Signal {
  id: string;
  label: string;
  detail?: string;
  severity: Severity;
  /** The service this finding sells, e.g. "Online booking + reminders". */
  pitch?: string;
  /** True when the finding is evidence they can pay (e.g. already runs ads). */
  positive?: boolean;
}

export interface AuditResult {
  url?: string;
  finalUrl?: string;
  fetchedAt: string;
  reachable: boolean;
  https: boolean;
  status?: number;
  responseMs?: number;
  bytes?: number;
  title?: string;
  description?: string;
  h1?: string;
  mobileViewport: boolean;
  analytics: string[];
  pixels: string[];
  booking: string[];
  chat: string[];
  reviewsWidgets: string[];
  cms?: string;
  hasContactForm: boolean;
  hasClickToCall: boolean;
  hasSchema: boolean;
  hasOgImage: boolean;
  copyrightYear?: number;
  socials: string[];
  emails: string[];
  phones: string[];
  /** The site's robots.txt asks automated visitors not to read it, so it wasn't audited. */
  robotsBlocked?: boolean;
  /** Brand colours found on the site (theme-color first, then the most used), as #rrggbb. */
  brandColors?: string[];
  /** The page's social share image, useful as a style reference for ad art. */
  ogImage?: string;
  error?: string;
}

export interface Lead {
  id: string;
  name: string;
  niche: string;
  category?: string;
  address?: string;
  city?: string;
  phone?: string;
  email?: string;
  website?: string;
  mapsUrl?: string;
  lat?: number;
  lon?: number;
  rating?: number;
  reviewCount?: number;
  source: LeadSource;
  sourceId?: string;
  /**
   * Found on Google with no website of its own to read, so it's saved without
   * a name: Google lets an app keep a place's ID and nothing else. Cleared
   * when the owner types a name.
   */
  unnamed?: boolean;
  /** A Google lead that holds nothing of Google's but its ID (lib/prospecting/own-site.ts). */
  googleClean?: boolean;
  stage: Stage;
  /** Estimated monthly retainer if they sign, in dollars. */
  value?: number;
  score?: number;
  signals?: Signal[];
  audit?: AuditResult;
  notes?: string;
  tags?: string[];
  contactName?: string;
  nextStep?: string;
  sample?: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  lastContactAt?: string;
  /** A demo AI receptionist built for this prospect from their website. */
  demo?: DemoAgent;
  /** The client's own ElevenLabs agent, once they pay. */
  clientAgentId?: string;
  /** An AI Website Guide (chat + voice agent for their site) built from their website. */
  guide?: GuideDemo;
  /** Inputs for the guide's ROI: their monthly website visitors and what one lead is worth. */
  guideRoi?: { monthlyVisitors?: number; leadValue?: number };
  /** Follow-up emails written with the first touch; autopilot drafts each when it's due. */
  sequence?: SequenceStep[];
}

export interface SequenceStep {
  /** Days after the first email was sent. */
  dayOffset: number;
  subject: string;
  body: string;
  draftedAt?: string;
}

export interface DemoAgent {
  agentId: string;
  /** Random token in the private demo link (/demo/<token>). */
  token: string;
  createdAt: string;
  knowledgeBaseId?: string;
  /** Voice sessions used today, to cap what a shared link can spend. */
  usage?: { day: string; sessions: number };
}

export type MotionShape = "circle" | "ring" | "rounded" | "square" | "pill" | "card" | "phone" | "bar";
export type MotionFill = "brand" | "accent" | "light" | "dark" | "logo" | "photo";
export type MotionSfx = "whoosh" | "hit" | "pullback" | "riser" | "ding";

/** One numbered shot of a motion ad: what you approve in the storyboard. */
export interface MotionShot {
  /** What happens, and how it morphs into the next shot. */
  note: string;
  seconds: number;
  /** The centre shape this shot morphs into. */
  shape: MotionShape;
  fill: MotionFill;
  /** Which uploaded photo, when fill is "photo". */
  photo?: number;
  /** Size of the shape, 0.2 to 1 of the frame's short side. */
  size: number;
  headline: string;
  sub?: string;
  stat?: { value: string; label: string };
  camera: "still" | "push" | "pull" | "tilt" | "orbit";
  accent: "none" | "orbit" | "burst" | "rings" | "lines";
  sfx: MotionSfx[];
  /** Optional narration for this shot. */
  voice?: string;
}

/** A picture for a motion ad, from their website or uploaded, with its size when known. */
export interface MotionImage {
  id: string;
  w?: number;
  h?: number;
  from: "website" | "upload";
}

/**
 * A motion-graphics ad made in code: assets, a numbered storyboard you
 * approve, then an animation rendered in the browser with sound.
 */
export interface MotionAd {
  id: string;
  leadId?: string;
  business: string;
  website?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  format: "vertical" | "square" | "landscape";
  brief: { goal: string; offer?: string; audience?: string; notes?: string; cta?: string };
  /** True things about the business the storyboard may use (rating, services, city). */
  facts: string[];
  /** The idea in one line. */
  concept: string;
  brand: { primary: string; accent: string; ink: string; light: string; dark: string };
  /** Their logo, photos (shots refer to them by number) and a music track. */
  assets: { logo?: MotionImage; photos: MotionImage[]; music?: { id: string; name: string } };
  shots: MotionShot[];
  status: "storyboard" | "approved";
  approvedAt?: string;
  revisions: { at: string; ask: string }[];
  /** Sound design: synthesized effects; music made in code (pad, pulse) or their uploaded track, and its volume; the voiceover. */
  sound: { sfx: boolean; bed: "none" | "pad" | "pulse" | "track"; music: number; voice: boolean };
  /** The narration, recorded in one take: where each shot's line is in the file. */
  voiceover?: { assetId: string; model: string; text: string; segments: { shot: number; from: number; to: number }[] };
  writtenBy: "claude" | "elevenlabs" | "template";
}

/** A public Reddit post asking for what you sell, found by the morning scan. */
export interface RedditSignal {
  id: string;
  subreddit: string;
  author: string;
  title: string;
  body: string;
  url: string;
  createdAt: string;
  comments: number;
  score: number;
  kinds: string[];
  reasons: string[];
  urgent: boolean;
  budget?: string;
  services: string[];
  competitors: string[];
  /** Claude's read of the post: only what the post itself says. */
  ai?: { intent: "high" | "medium" | "low" | "none"; need: string; summary: string; business?: string; website?: string; location?: string; budget?: string };
  /** Contact details the poster shared in the post. */
  contact: { emails: string[]; websites: string[] };
  status: "new" | "saved" | "replied" | "drafted" | "dismissed";
  leadId?: string;
  reply?: string;
  foundAt: string;
}

/** Something true about a business, and where it came from: all a video ad's script may say about them. */
export interface VideoFact {
  id: string;
  kind: "business" | "gap" | "strength" | "industry" | "research";
  text: string;
  source: string;
  url?: string;
}

export interface VideoScene {
  kind: "hook" | "fact" | "problem" | "solution" | "cta";
  /** On screen, a few words. */
  headline: string;
  /** On screen under the headline. */
  sub: string;
  /** What the narrator says. */
  voiceover: string;
  visual: "logo" | "photo" | "website" | "stat" | "product" | "plain";
  stat?: { value: string; label: string };
  /** The product a solution scene sells. */
  productId?: string;
  /** The facts it rests on. */
  factIds: string[];
}

/**
 * A personalised video ad for one business, made from their real data to
 * sell the products picked for them. Drawn in the browser (and recorded to a
 * file there); its private page is /video/<token>.
 */
export interface VideoAd {
  id: string;
  token: string;
  leadId: string;
  business: string;
  createdAt: string;
  createdBy: string;
  format: "vertical" | "square";
  /** Store product ids it sells. */
  products: string[];
  facts: VideoFact[];
  scenes: VideoScene[];
  /** When each scene starts, in seconds, and the length. */
  timing: { starts: number[]; total: number };
  /** Their brand colour, readable text colour, and logo and photo (asset ids). */
  brand: { color: string; ink: string; logo?: string; photo?: string; domain?: string };
  voiceover?: { assetId: string; model: string };
  email: { subject: string; body: string };
  writtenBy: "claude" | "elevenlabs" | "template";
  views?: number;
  lastViewedAt?: string;
}

/** An AI Website Guide built for a prospect: their website's knowledge, a demo page, and later their live widget. */
export interface GuideDemo {
  agentId: string;
  /** Random token in the private demo page (/guide/<token>). */
  token: string;
  createdAt: string;
  /** The guide's first name, e.g. "Ava". */
  name: string;
  knowledge: { id: string; name: string }[];
  /** Pages of their website the knowledge base was built from. */
  pages: { url: string; title?: string }[];
  faqs: number;
  brand?: { name?: string; color?: string; logo?: string; image?: string; headline?: string; tagline?: string; services?: string[] };
  /** The five questions to ask it in front of the owner, with its answers when tested. */
  questions: { q: string; answer?: string; unsure?: boolean; note?: string }[];
  testedAt?: string;
  /** Demo sessions used today, to cap what a shared link can spend. */
  usage?: { day: string; sessions: number };
  /** Installed on their real website for a free trial. */
  trial?: { domain: string; startedAt: string; endsAt: string };
}

/** What a business's own website says about it, as read by Rainmaker's crawler. */
export interface OwnSite {
  /** The address the site answered at. */
  website: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
}

/** A business found by search, before it is saved as a lead. */
export interface Prospect {
  key: string;
  name: string;
  niche: string;
  category?: string;
  address?: string;
  city?: string;
  phone?: string;
  email?: string;
  website?: string;
  mapsUrl?: string;
  lat?: number;
  lon?: number;
  rating?: number;
  reviewCount?: number;
  openNow?: boolean;
  source: LeadSource;
  sourceId?: string;
  /** Every source that listed it, e.g. ["OpenStreetMap", "City of Edmonton business licences"]. */
  foundIn?: string[];
  /** The website wasn't listed; Rainmaker's crawler found it. */
  websiteFound?: boolean;
  score?: number;
  signals?: Signal[];
  audit?: AuditResult;
  savedLeadId?: string;
  /**
   * For a business found on Google: what its own website says. It's all that
   * may be saved about it besides Google's ID (lib/prospecting/own-site.ts).
   */
  own?: OwnSite;
  /** Found on Google with no website of its own to read: there's no name to save. */
  unnamed?: boolean;
}

export type Channel = "email" | "sms" | "dm" | "call";

export interface Draft {
  id: string;
  leadId?: string;
  leadName?: string;
  channel: Channel;
  to?: string;
  subject?: string;
  body: string;
  /** Why this message, in one line (shown to you, not sent). */
  rationale?: string;
  status: "pending" | "sent" | "discarded";
  createdBy: string;
  runId?: string;
  createdAt: string;
  sentAt?: string;
  /** gmail: sent from Rainmaker through the owner's Gmail; resend: by the email service older versions used. */
  sentVia?: "gmail" | "resend" | "manual";
  /** The email Rainmaker sent for it (lib/mail). */
  mailId?: string;
  /** Send it as a reply in this Gmail conversation. */
  threadId?: string;
  /** A sequence email waiting for approval: sending it moves the sequence on. */
  enrollmentId?: string;
  error?: string;
  sample?: boolean;
}

export interface AdAngle {
  name: string;
  hook: string;
  why: string;
}

export interface MetaAd {
  angle: string;
  primaryText: string;
  headline: string;
  description: string;
  cta: string;
  creativeIdea: string;
}

export interface VideoScript {
  title: string;
  hook: string;
  script: string;
  shots: string[];
}

export interface Creative {
  headline: string;
  subline: string;
  badge: string;
  cta: string;
  palette: { bg: string; fg: string; accent: string };
  /** Prompt for custom background art (no text in the image; the card adds it). */
  artPrompt?: string;
}

export type ArtSize = "square" | "story" | "landscape";

/** Custom ad art made with the ElevenLabs Image & Video API and stored as an asset. */
export interface ArtAsset {
  assetId: string;
  prompt: string;
  model: string;
  createdAt: string;
}

/** An audio ad or voiceover made with ElevenLabs text to speech. */
export interface Voiceover {
  id: string;
  assetId: string;
  voiceId: string;
  voiceName?: string;
  text: string;
  createdAt: string;
}

export interface AdCampaign {
  id: string;
  leadId?: string;
  businessName: string;
  niche?: string;
  location?: string;
  goal: string;
  offer?: string;
  website?: string;
  createdAt: string;
  createdBy: string;
  sample?: boolean;
  strategy: {
    summary: string;
    audience: string;
    angles: AdAngle[];
    budget: string;
    kpis: string[];
  };
  meta: MetaAd[];
  google: {
    headlines: string[];
    descriptions: string[];
    keywords: string[];
    negativeKeywords: string[];
  };
  video: VideoScript[];
  landing: {
    headline: string;
    subheadline: string;
    bullets: string[];
    cta: string;
  };
  creative: Creative;
  /** A 20-30 second audio ad (radio, streaming, on-hold), spoken words only. */
  audio?: { title: string; script: string };
  art?: Partial<Record<ArtSize, ArtAsset>>;
  voiceovers?: Voiceover[];
}

export interface Task {
  id: string;
  title: string;
  leadId?: string;
  due?: string;
  done: boolean;
  createdBy: string;
  createdAt: string;
}

export interface AgencyProfile {
  agencyName: string;
  ownerName: string;
  email: string;
  phone: string;
  website: string;
  city: string;
  services: string[];
  coreOffer: string;
  pricing: string;
  calendarUrl: string;
  voice: string;
  targetNiches: string[];
  proof: string;
  /** Postal address for the email footer (US CAN-SPAM requires one). */
  mailingAddress: string;
  /** The owner's time zone, as their browser gave it ("America/Toronto"): the morning jobs go by it. */
  timeZone?: string;
}

export type RunStatus = "running" | "waiting" | "done" | "error" | "stopped";

export type RunEventKind = "status" | "thinking" | "message" | "tool_call" | "tool_result" | "error" | "user";

export interface RunEvent {
  id: string;
  at: string;
  kind: RunEventKind;
  text?: string;
  tool?: string;
  input?: unknown;
  ok?: boolean;
}

export interface AgentRun {
  id: string;
  agentId: string;
  goal: string;
  status: RunStatus;
  runtime: "managed" | "messages" | "demo" | "elevenlabs";
  sessionId?: string;
  startedAt: string;
  endedAt?: string;
  events: RunEvent[];
  summary?: string;
  error?: string;
  usage?: { inputTokens: number; outputTokens: number; costUsd?: number };
}

export interface Activity {
  id: string;
  at: string;
  text: string;
  kind: "lead" | "draft" | "ad" | "agent" | "stage" | "task" | "system";
  leadId?: string;
  agentId?: string;
  /** About a test purchase (see Order.test): shown as a test, removed with it, never counted. */
  test?: boolean;
}

// ── Store, orders and payments ────────────────────────────────

export type BillingInterval = "month" | "year";
export type PaymentProvider = "stripe" | "paypal" | "manual";
export type OrderStatus = "pending" | "active" | "past_due" | "canceled";

export interface OrderPayment {
  at: string;
  /** Dollars. */
  amount: number;
  ref?: string;
}

export interface FulfillmentStep {
  id: string;
  label: string;
  status: "todo" | "done" | "error" | "skipped";
  detail?: string;
  at?: string;
}

export interface Order {
  id: string;
  provider: PaymentProvider;
  /** A plan or product id from the catalog. */
  offerId: string;
  offerName: string;
  interval: BillingInterval;
  /** Recurring price per interval, in dollars. */
  amount: number;
  setupFee: number;
  currency: string;
  status: OrderStatus;
  email?: string;
  name?: string;
  business?: string;
  phone?: string;
  website?: string;
  notes?: string;
  /** Stripe checkout session id or PayPal subscription id. */
  providerRef?: string;
  subscriptionId?: string;
  customerId?: string;
  leadId?: string;
  payments: OrderPayment[];
  fulfillment?: { status: "queued" | "running" | "done" | "error"; steps: FulfillmentStep[]; updatedAt: string };
  createdAt: string;
  updatedAt: string;
  activatedAt?: string;
  canceledAt?: string;
  /** When autopilot drafted an "abandoned checkout" nudge. */
  nudgedAt?: string;
  /**
   * A test purchase: checked out while Stripe or PayPal was in test (sandbox)
   * mode, so no real money moved. Listed in Sales with a Test tag and
   * removable in one tap; never counted as revenue, never given a lead,
   * and never onboarded by itself (onboarding builds real agents and sends
   * real email).
   */
  test?: boolean;
}

/** Owner overrides for one catalog offer. */
export interface PriceOverride {
  monthly?: number;
  setup?: number;
  hidden?: boolean;
}

export type StoreCurrency = "usd" | "cad" | "gbp" | "eur" | "aud";

export interface StoreSettings {
  /** Public storefront switched on. */
  enabled: boolean;
  /** Prices on the store are in this currency (Stripe and PayPal charge in it). */
  currency: StoreCurrency;
  headline: string;
  subheadline: string;
  /** Name the AI sales assistant introduces itself with. */
  assistantName: string;
  /** Mention that products are built on ElevenLabs technology (plain text, no logos). */
  showEngine: boolean;
  /** Offer annual billing (10 months' price for 12). */
  annual: boolean;
  /** Waive setup fees when paying yearly. */
  waiveSetupOnAnnual: boolean;
  /** Extra minutes beyond what a plan includes, $ per minute (shown on the store). */
  overagePerMinute: number;
  prices: Record<string, PriceOverride>;
  /** The sales assistant Rainmaker created or synced in ElevenLabs. */
  salesAgent?: { agentId: string; toolIds: Record<string, string>; syncedAt: string };
}

export interface PaymentsState {
  stripe: {
    webhookId?: string;
    webhookSecret?: string;
    webhookUrl?: string;
    /** Which Stripe key the webhook was made with (a hash). A different key, e.g. after going from test to live, means it has to be connected again. */
    keyMark?: string;
    /** The last automatic attempt to connect it, so a key that can't do it isn't retried on every page. */
    autoTried?: { keyMark: string; at: string; error?: string };
  };
  paypal: { webhookId?: string; webhookUrl?: string; products: Record<string, string>; plans: Record<string, string> };
  /** Webhook event ids already handled (providers retry deliveries). */
  seenEvents: string[];
}

// ── Autopilot ─────────────────────────────────────────────────

export interface AutopilotConfig {
  enabled: boolean;
  /** Cities to prospect, in rotation, e.g. "Mississauga, ON". */
  cities: string[];
  /** Niche ids to prospect, in rotation. Empty = the agency's target niches. */
  niches: string[];
  /** New businesses to look at per run. */
  leadsPerRun: number;
  /** Only save businesses scoring at least this. */
  minScore: number;
  /** Personalized work (outreach, demo, ads) for at most this many new leads per run. */
  personalizePerRun: number;
  draftOutreach: boolean;
  buildDemos: boolean;
  buildAds: boolean;
  makeArt: boolean;
  followUps: boolean;
  /** Send approved-quality emails without waiting for a human (email only, never texts or calls). */
  autoSend: boolean;
  dailySendCap: number;
  fulfillOrders: boolean;
  /** Email the owner a summary after each run. */
  emailSummary: boolean;
}

export interface AutopilotLogLine {
  kind: "prospect" | "outreach" | "demo" | "ads" | "art" | "followup" | "fulfill" | "send" | "info" | "error";
  text: string;
  leadId?: string;
  orderId?: string;
}

export interface AutopilotRun {
  id: string;
  trigger: "cron" | "manual";
  startedAt: string;
  endedAt?: string;
  status: "running" | "done" | "error";
  lines: AutopilotLogLine[];
  counts: { found: number; saved: number; drafted: number; demos: number; ads: number; sent: number; fulfilled: number };
}

export interface AutopilotState {
  config: AutopilotConfig;
  /** Position in the niche × city rotation. */
  cursor: number;
  /** A run holds this until it finishes, so two runs never overlap. */
  lockUntil?: string;
  sent: { day: string; count: number };
  runs: AutopilotRun[];
}

export interface ManagedAgentRecord {
  id: string;
  version: number;
  hash: string;
}

// ── Faceless videos ─────────────────────────────────────────

/** What makes a video that's working keep people watching, studied from its title and transcript. */
export interface FacelessAnalysis {
  niche: string;
  audience: string;
  hook: { style: string; seconds: number; pattern: string };
  /** In order; share is the part of the runtime each takes (they add up to about 1). */
  beats: { name: string; purpose: string; share: number }[];
  pacing: { sceneSeconds: number; sentenceStyle: string; interruptEverySeconds: number };
  retention: string[];
  titleFormula: string;
  titleIdeas: string[];
  visualStyle: string;
  voiceStyle: string;
  avoid: string[];
}

/** A format to model: the pattern of one video that works, without its words. */
export interface FacelessFormat {
  id: string;
  name: string;
  source: { url?: string; title: string; views?: number; durationSec?: number; words: number };
  stats: { words: number; avgSentenceWords?: number; wpm?: number };
  analysis: FacelessAnalysis;
  /**
   * A stored file holding hashes of every run of 6 words in the model
   * video's transcript, to check new scripts don't copy it. The transcript
   * itself isn't kept.
   */
  fingerprintId?: string;
  createdAt: string;
}

export type FacelessLength = "short" | "long";
export type FacelessVisuals = "animated" | "ai" | "stock" | "text";
export type AnimationStyle = "cartoon" | "anime" | "3d" | "clay" | "storybook" | "comic" | "lifelike";

export interface FacelessScene {
  id: string;
  narration: string;
  /** What's on screen: a clip prompt (animated), an image prompt (AI), a search (stock) or the words to show (text). */
  visual: string;
  /** The picture, from the scene's `visual` at the time (so an edited prompt shows as out of date). */
  image?: { assetId: string; source: "ai" | "stock"; from: string; stockId?: number; credit?: { name: string; url: string } };
  /** The moving clip Grok made from the scene's `visual` at the time: its length, file size, and what it cost in US dollars. */
  clip?: { assetId: string; from: string; seconds: number; bytes: number; cost: number };
  /** A clip Grok is still making, so it's picked up again (not paid for twice) if the screen was closed. */
  clipJob?: { requestId: string; from: string; seconds: number; startedAt: string };
  /**
   * The narration's audio, how long it runs, and a stored file with when
   * each word is said (kept out of the main data so it stays small).
   */
  voice?: { assetId: string; seconds: number; timingId: string; voiceId: string };
}

export interface FacelessVideo {
  id: string;
  formatId?: string;
  topic: string;
  /** The original idea this video brings, so it isn't a copy of the one it models. */
  angle: string;
  length: FacelessLength;
  visuals: FacelessVisuals;
  /** Animated videos: the art style, and the characters and world every clip shares (so clips made separately match). */
  style?: AnimationStyle;
  look?: string;
  /** Animated videos: what Grok has charged for this video's clips so far, in US dollars, including clips made again. */
  clipSpend?: number;
  voiceId?: string;
  music: "pad" | "none";
  title: string;
  titleOptions: string[];
  description: string;
  tags: string[];
  scenes: FacelessScene[];
  /** Runs of 6+ words that match the model video. Empty when the script is original. */
  copied: string[];
  /** Where it went on YouTube, once it's been posted from here. */
  posted?: { youtubeId: string; url: string; at: string; privacy: YouTubePrivacy; channelTitle?: string };
  /** A daily video: the owner's day it was made for ("2026-12-06"). */
  daily?: string;
  /** A daily video whose voice, pictures and clips were removed to save space after it was posted: when. That's done once; made again, they stay. */
  cleared?: string;
  createdAt: string;
  updatedAt: string;
}

// ── YouTube ─────────────────────────────────────────────────

export type YouTubePrivacy = "public" | "unlisted" | "private";

/** The owner's YouTube channel, connected by signing in with Google. The key is kept sealed, like Gmail's. */
export interface YouTubeAccount {
  channelId: string;
  channelTitle: string;
  /** "@northpeak", when the channel has one. */
  handle?: string;
  /** Google's lasting key, sealed (lib/mail/seal.ts). Never sent to the browser. */
  token: string;
  scope: string;
  connectedAt: string;
  /** Google stopped accepting the key: what to tell the owner. */
  error?: string;
}

export interface YouTubeState {
  account?: YouTubeAccount;
  /** Who can see a video posted from here, unless changed for that video. Public when not set. */
  privacy?: YouTubePrivacy;
  /** Whether the channel's videos are made for children (YouTube asks for every video). No when not set. */
  madeForKids?: boolean;
}

/** What the daily video is made with, and where today's has got to. */
export interface DailyVideos {
  on: boolean;
  formatId?: string;
  visuals: FacelessVisuals;
  style?: AnimationStyle;
  voiceId?: string;
  music: "pad" | "none";
  /** What the channel is about, in the owner's words: every subject is picked to fit it. */
  about?: string;
  /** The owner's day the last daily video was started for. */
  day?: string;
  /** A check is picking a subject and writing the script right now: its mark. Switching daily videos off clears it, and that check then stops at the script. */
  starting?: string;
  /** The video being made now, until its voice and pictures are all there. */
  makingId?: string;
  /** The video being made needs the owner (this is what they'll be told), but clips already ordered are still being drawn: the checks only collect those, then it ends. */
  endNote?: string;
  /** How many checks have worked on it without it getting further (it's given up on after a few). */
  tries?: number;
  /** When a check last worked on it without getting further: the next try waits a few minutes. */
  triedAt?: string;
  /** Why the last one couldn't be made or finished, in plain words. Cleared when one is made. */
  note?: string;
  noteAt?: string;
  /** The video the note is about, when it's about one (the note goes once that video is finished, posted or deleted). */
  noteFor?: string;
  /** Starting a day's video failed (the writer was down, say): which day, how many times, and when last. It's tried again a few times that day. */
  startFails?: { day: string; n: number; at: string };
  /** The subjects of the daily videos made so far, newest first. Kept after a video is deleted or leaves the list, so a subject isn't made twice. */
  subjects?: string[];
}

/** An ElevenLabs agent Rainmaker made and keeps in step with the code; hash is the spec it was synced from. */
export interface HelperAgentRecord {
  agentId: string;
  toolIds: Record<string, string>;
  syncedAt: string;
  hash?: string;
}

export interface Db {
  version: 1;
  profile: AgencyProfile;
  leads: Lead[];
  drafts: Draft[];
  campaigns: AdCampaign[];
  tasks: Task[];
  runs: AgentRun[];
  activity: Activity[];
  managed: {
    environmentId?: string;
    agents: Record<string, ManagedAgentRecord>;
  };
  /** Run ids someone asked to stop (works across server instances). */
  stopRequests?: string[];
  orders: Order[];
  store: StoreSettings;
  payments: PaymentsState;
  autopilot: AutopilotState;
  /** The CRM copilot's ElevenLabs agent, once synced from this app; hash is the spec it was synced from. */
  copilot?: { agentId: string; toolIds: Record<string, string>; syncedAt: string; hash?: string };
  /**
   * Who does the AI work (Settings): Claude, or the owner's ElevenLabs agent.
   * With ElevenLabs, two helper agents in their workspace do it: a writer
   * (scripts, emails, ads) and a team agent (the Agents and Autopilot).
   * With Claude picked, the ElevenLabs agent also takes over while Claude
   * can't work (out of credits, key refused), unless backup is false.
   */
  brain?: {
    use: "claude" | "elevenlabs";
    writer?: HelperAgentRecord;
    team?: HelperAgentRecord;
    /** false: never let the ElevenLabs agent take over from Claude. Missing means it may. */
    backup?: boolean;
    /** Set while Claude can't work at all; cleared when it works again or the owner changes the pick. */
    claudeDown?: ClaudeDown;
  };
  /** Video ads made for leads. */
  videos?: VideoAd[];
  /** Motion ads made in code. */
  motion?: MotionAd[];
  /** Reddit buyers: settings, the posts found, and the last scan. */
  reddit?: { config: RedditConfig; signals: RedditSignal[]; lastScanAt?: string; lastErrors?: string[] };
  /** Faceless videos: formats studied from videos that work, the videos made from them, and the one made every day. */
  faceless?: { formats: FacelessFormat[]; videos: FacelessVideo[]; daily?: DailyVideos };
  /** The owner's YouTube channel, for posting finished videos. */
  youtube?: YouTubeState;
  /** Setup screen: optional items the owner chose to skip (see lib/setup.ts). */
  setup?: { skipped: string[] };
  /** When the owner last talked to the copilot, for its "since your last visit" greeting. */
  copilotSeen?: { lastSessionAt: string; briefSince?: string };
  /** Email through the owner's Gmail: the connection, settings, templates, sequences and newsletters (lib/mail). */
  mail?: MailState;
  seeded: boolean;
}
