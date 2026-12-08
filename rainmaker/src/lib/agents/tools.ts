import "server-only";
import { STAGES, type Lead, type Prospect, type Stage } from "@/lib/types";
import { claudeEnabled, elevenEnabled } from "@/lib/config";
import { claudeOnly, webResearchReady, writingReady } from "@/lib/brain";
import { claudeBlock } from "@/lib/claude/client";
import { getNiche } from "@/lib/niches";
import { domainOf } from "@/lib/net";
import { auditWebsite } from "@/lib/prospecting/audit";
import { deriveSignals, scoreProspect, topSignals } from "@/lib/prospecting/score";
import { findBusinesses, resolveNiche, scoreAll } from "@/lib/prospecting/search";
import { generateCampaign, templateCampaign, toCampaign } from "@/lib/claude/ads";
import { researchWeb } from "@/lib/claude/research";
import { addKnowledge, buildGuide, draftGuidePitch, guideReport, guideUrl, setGuideRoi, startGuideTrial, testGuide } from "@/lib/offers/guide";
import { INTENT_LABEL, estimateGuideRoi, intentFor, leadValueFor } from "@/lib/offers/guide-math";
import { createVideoAd, emailVideoAd, productChoices, videoUrl } from "@/lib/video/make";
import { redditState, scanReddit } from "@/lib/reddit/scan";
import {
  createDraft,
  createTask,
  getLead,
  getProfile,
  listDrafts,
  listLeads,
  listTasks,
  saveCampaign,
  saveProspects,
  updateLead,
} from "@/lib/repo";
import type { AgentId, ToolName } from "./roster";
import { notConnected } from "@/lib/setup";
import { assertNamed } from "@/lib/http";
import { fcResearch, firecrawlEnabled } from "@/lib/firecrawl";
import { MAIL_TOOLS } from "./mail-tools";
import { readTradingLab } from "@/lib/trading/reader";
import { partOf, REPORT_PARTS } from "@/lib/trading/report";

export interface ToolContext {
  runId: string;
  /** Who acts: one of the agents, or the copilot on the owner's instruction. */
  agentId: AgentId | "copilot";
  /** Prospects returned by find_businesses in this run, by key. */
  prospects: Map<string, Prospect>;
}

export interface ToolDef {
  name: ToolName;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  /** Human-readable step for the run timeline. */
  describe: (input: Record<string, unknown>) => string;
  run: (input: Record<string, unknown>, ctx: ToolContext) => Promise<{ result: unknown; summary: string }>;
}

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const int = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : dflt;
};
const STAGE_IDS = STAGES.map((s) => s.id);

function compactLead(l: Lead, drafts: number) {
  return {
    lead_id: l.id,
    name: l.name,
    niche: l.niche,
    stage: l.stage,
    score: l.score,
    city: l.city ?? l.address,
    website: domainOf(l.website) ?? null,
    phone: l.phone ?? null,
    email: l.email ?? null,
    rating: l.rating ?? null,
    reviews: l.reviewCount ?? null,
    top_gaps: topSignals(l.signals, 3).map((s) => s.label),
    next_step: l.nextStep ?? null,
    last_contact: l.lastContactAt ?? null,
    pending_drafts: drafts,
  };
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[^\d.]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** The lead a guide tool works on, or an error result to return. */
async function guideLead(input: Record<string, unknown>) {
  const id = str(input.lead_id, 80);
  const lead = id ? await getLead(id) : undefined;
  return lead ?? null;
}
const noLead = { result: { error: "Lead not found. Use list_leads to get its lead_id." }, summary: "Lead not found" };
const needsEleven = { result: { error: notConnected("elevenlabs", "AI guides") }, summary: "ElevenLabs not connected" };
const by = (ctx: ToolContext) => (ctx.agentId === "copilot" ? "copilot" : `agent:${ctx.agentId}`);

// The AI Website Guide offer: a chat and voice agent on a business's website
// that answers visitors and passes them the leads.
const GUIDE_TOOLS: Record<
  | "estimate_ai_guide"
  | "build_ai_guide"
  | "test_ai_guide"
  | "pitch_ai_guide"
  | "start_ai_guide_trial"
  | "ai_guide_report"
  | "teach_ai_guide"
  | "create_video_ad"
  | "email_video_ad"
  | "find_reddit_buyers",
  ToolDef
> = {
  estimate_ai_guide: {
    name: "estimate_ai_guide",
    description:
      "Size the AI Website Guide offer (a chat and voice guide on their website that answers visitors and captures leads) for a business: how well their niche fits (need-to-have services convert best), and from their monthly website visitors the chats (5%) and leads (2.5%) it should bring, what those are worth, and what to charge ($300 to $4,000+ a month, plus a setup fee for big sites). Pass monthly_visitors when known (Semrush, Similarweb or their Google Analytics). With lead_id, the numbers are saved on the lead.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "The lead, if they're in the pipeline" },
        niche: { type: "string", description: "Niche id, when there's no lead (hvac, plumber, dentist…)" },
        monthly_visitors: { type: "number", description: "Website visitors a month" },
        lead_value: { type: "number", description: "What one new lead is worth to them, in dollars (default: typical for the niche)" },
      },
    },
    describe: () => "Sizing the AI website guide offer",
    run: async (input) => {
      const lead = await guideLead(input);
      if (input.lead_id && !lead) return noLead;
      const niche = lead?.niche ?? str(input.niche, 40);
      const visitors = num(input.monthly_visitors) ?? lead?.guideRoi?.monthlyVisitors ?? 0;
      const leadValue = num(input.lead_value) ?? lead?.guideRoi?.leadValue ?? leadValueFor(niche);
      if (lead && (num(input.monthly_visitors) !== undefined || num(input.lead_value) !== undefined)) await setGuideRoi(lead.id, { monthlyVisitors: visitors, leadValue });
      const roi = estimateGuideRoi({ monthlyVisitors: visitors, leadValue, pages: lead?.guide?.pages.length });
      const fit = INTENT_LABEL[intentFor(niche)];
      return {
        result: {
          business: lead?.name ?? null,
          fit: fit.label,
          advice: fit.advice,
          monthly_visitors: visitors || null,
          lead_value: leadValue,
          chats_per_month: roi.chats,
          leads_per_month: roi.leads,
          lead_value_per_month: roi.value,
          suggested_monthly_price: roi.price.monthly,
          price_can_go_higher: roi.price.plus,
          setup_fee: roi.price.setup,
          setup_note: roi.price.setupNote,
          note: visitors ? null : "No traffic number yet. Check Semrush or Similarweb, or ask for their Google Analytics. Small sites start at $300 a month.",
          has_guide: Boolean(lead?.guide),
        },
        summary: visitors ? `${roi.leads} leads a month; charge $${roi.price.monthly}${roi.price.plus ? "+" : ""}/mo` : `${fit.label}; needs their traffic`,
      };
    },
  },
  build_ai_guide: {
    name: "build_ai_guide",
    description:
      "Build the AI Website Guide for a lead: reads their website (services, pricing, FAQs, booking and contact pages) into a knowledge base, creates the chat and voice guide in ElevenLabs (it says it's an AI and takes visitors' name and number), and makes a private demo page, a one-page copy of their site with the guide on it, plus five questions to ask it in front of the owner. Takes up to a minute. If their website blocks automated reading or there is none, pass details the owner gave you. Returns the demo link.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        details: { type: "string", description: "Only when their site can't be read: services, prices, hours, areas, common questions and answers" },
      },
      required: ["lead_id"],
    },
    describe: () => "Building the AI website guide",
    run: async (input, ctx) => {
      if (!elevenEnabled()) return needsEleven;
      const lead = await guideLead(input);
      if (!lead) return noLead;
      const existed = Boolean(lead.guide);
      const g = await buildGuide(lead.id, by(ctx), { text: str(input.details, 60_000) || undefined });
      return {
        result: {
          business: lead.name,
          already_built: existed,
          guide_name: g.name,
          demo_url: guideUrl(g.token),
          pages_read: g.pages.length,
          faqs_found: g.faqs,
          demo_questions: g.questions.map((q) => q.q),
          next: "Test the five questions (test_ai_guide), then write the pitch (pitch_ai_guide).",
        },
        summary: existed ? `${lead.name} already has ${g.name}` : `Built ${g.name} from ${g.pages.length} pages`,
      };
    },
  },
  test_ai_guide: {
    name: "test_ai_guide",
    description: "Ask a lead's AI guide its five demo questions, as a website visitor would, and report each answer and whether it needs work (it wasn't sure, so a fact is missing). Run it before showing the guide to the owner. Takes about a minute.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] },
    describe: () => "Testing the AI guide's demo questions",
    run: async (input) => {
      if (!elevenEnabled()) return needsEleven;
      const lead = await guideLead(input);
      if (!lead) return noLead;
      if (!lead.guide) return { result: { error: "No AI guide yet. Build it first with build_ai_guide." }, summary: "No guide" };
      const g = await testGuide(lead.id);
      const bad = g.questions.filter((q) => q.unsure).length;
      return {
        result: {
          questions: g.questions.map((q) => ({ question: q.q, answer: q.answer ?? null, needs_work: Boolean(q.unsure), why: q.unsure ? (q.note ?? null) : null })),
          fix: bad ? "Add the missing facts with teach_ai_guide, then test again." : null,
        },
        summary: bad ? `${bad} of ${g.questions.length} answers need work` : `All ${g.questions.length} answered well`,
      };
    },
  },
  pitch_ai_guide: {
    name: "pitch_ai_guide",
    description:
      "Write the AI Website Guide pitch for a lead as drafts in the Inbox: an email, a text and a cold call script, each with their demo link and the offer (10–20% more website leads; free on their site for a few weeks, no credit card; then the monthly price). Nothing is sent. The guide must be built first.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] },
    describe: () => "Writing the AI guide pitch",
    run: async (input, ctx) => {
      const lead = await guideLead(input);
      if (!lead) return noLead;
      if (!lead.guide) return { result: { error: "No AI guide yet. Build it first with build_ai_guide, so the pitch can link to their demo." }, summary: "No guide" };
      const n = await draftGuidePitch(lead.id, undefined, by(ctx));
      return { result: { drafts: n, channels: ["email", "sms", "call"], demo_url: guideUrl(lead.guide.token), where: "Inbox, waiting for approval" }, summary: `${n} drafts in the Inbox` };
    },
  },
  start_ai_guide_trial: {
    name: "start_ai_guide_trial",
    description:
      "Start the free trial once the owner has agreed: the lead's AI guide goes public, but only on their website's domain, with the call to action \"Click here for a quick answer\" at the top of the page. Returns the two lines of embed code to put on their site, and adds tasks for the first leads report and the end of the trial. Ask the user before calling, and pass confirmed true only after they say yes.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        website: { type: "string", description: "Their website or domain (default: the one on the lead)" },
        weeks: { type: "integer", description: "Trial length, 2 to 4 weeks (default 4)" },
        confirmed: { type: "boolean", description: "True only after the user said yes to putting it live" },
      },
      required: ["lead_id", "confirmed"],
    },
    describe: () => "Putting the AI guide on their website",
    run: async (input) => {
      if (input.confirmed !== true) return { result: { error: "Ask the user to confirm first, then call again with confirmed true." }, summary: "Needs confirmation" };
      if (!elevenEnabled()) return needsEleven;
      const lead = await guideLead(input);
      if (!lead) return noLead;
      if (!lead.guide) return { result: { error: "No AI guide yet. Build it first with build_ai_guide." }, summary: "No guide" };
      const r = await startGuideTrial(lead.id, str(input.website, 300) ?? lead.website ?? "", int(input.weeks, 2, 4, 4));
      return {
        result: { live_on: r.guide.trial?.domain, trial_ends: r.guide.trial?.endsAt.slice(0, 10), embed_code: r.snippet, install: "Paste the two lines just before </body> on every page, or in their site builder's custom code box." },
        summary: `Live on ${r.guide.trial?.domain}`,
      };
    },
  },
  ai_guide_report: {
    name: "ai_guide_report",
    description: "What a lead's AI guide has done: conversations and leads captured in the last 30 days, the visitors who left their details (name, phone or email, what they wanted), and questions it couldn't answer (to fix with teach_ai_guide). Use it for the weekly leads report and the monthly upkeep.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] },
    describe: () => "Checking the AI guide's conversations",
    run: async (input) => {
      if (!elevenEnabled()) return needsEleven;
      const lead = await guideLead(input);
      if (!lead) return noLead;
      if (!lead.guide) return { result: { error: "This lead has no AI guide." }, summary: "No guide" };
      const r = await guideReport(lead.id);
      return {
        result: {
          business: lead.name,
          live_on: lead.guide.trial?.domain ?? null,
          trial_ends: lead.guide.trial?.endsAt.slice(0, 10) ?? null,
          last_30_days: r.last30,
          captured_leads: r.leads.slice(0, 15).map((c) => ({ when: c.at.slice(0, 10), name: c.contact.name ?? null, phone: c.contact.phone ?? null, email: c.contact.email ?? null, wanted: c.contact.need ?? c.title ?? null })),
          unanswered_questions: r.unanswered,
        },
        summary: `${r.last30.conversations} conversations, ${r.last30.leads} leads in 30 days`,
      };
    },
  },
  create_video_ad: {
    name: "create_video_ad",
    description:
      "Make a video ad for a lead: a short video for the owner about their own business, made only from real data (their website check, their website's headline, services, logo, photo and colour, facts about their industry, and web research when Claude is connected), showing how the chosen store products would fix what we found. ElevenLabs narrates it when connected. Takes up to two minutes. Give product_ids from the store, up to 4, or leave them out to use the ones that fit their findings. Returns its private link.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        product_ids: { type: "array", items: { type: "string" }, description: "Store product ids to sell, up to 4 (default: the ones their findings point to)" },
        format: { type: "string", enum: ["vertical", "square"], description: "vertical 9:16 (default) or square 1:1" },
        research: { type: "boolean", description: "Search the web about them first (default true when Claude is connected)" },
      },
      required: ["lead_id"],
    },
    describe: () => "Making a video ad",
    run: async (input, ctx) => {
      const lead = await guideLead(input);
      if (!lead) return noLead;
      let ids = Array.isArray(input.product_ids) ? input.product_ids.map(String).slice(0, 4) : [];
      if (!ids.length) ids = (await productChoices(lead)).filter((c) => c.recommended).slice(0, 3).map((c) => c.id);
      const { video, notes } = await createVideoAd(lead.id, { products: ids, format: input.format === "square" ? "square" : "vertical", research: input.research !== false, voice: true, createdBy: by(ctx) });
      return {
        result: {
          video_id: video.id,
          link: videoUrl(video.token),
          business: lead.name,
          sells: video.products,
          scenes: video.scenes.map((s) => s.headline),
          facts_used: video.facts.length,
          narrated: Boolean(video.voiceover),
          written_by: video.writtenBy,
          notes,
          next: "Show it in Ad Studio (go_to ad_studio), or draft the email with email_video_ad.",
        },
        summary: `Video ad for ${lead.name}: ${video.scenes.length} scenes`,
      };
    },
  },
  email_video_ad: {
    name: "email_video_ad",
    description: "Draft the email that goes with a video ad, to the lead's email address (or the one given), with the private video link. It waits in the Inbox for approval; nothing is sent.",
    input_schema: { type: "object", properties: { video_id: { type: "string" }, to: { type: "string", description: "Email address, if the lead has none" } }, required: ["video_id"] },
    describe: () => "Drafting the video ad email",
    run: async (input, ctx) => {
      const d = await emailVideoAd(String(input.video_id ?? ""), { to: str(input.to, 200), createdBy: by(ctx) });
      return { result: { draft_id: d.id, to: d.to ?? null, subject: d.subject ?? null, where: "Inbox, waiting for approval" }, summary: `Email drafted to ${d.to}` };
    },
  },
  find_reddit_buyers: {
    name: "find_reddit_buyers",
    description:
      "Find people who just asked on Reddit for what the agency sells: fresh posts in the subreddits set in Find clients → Reddit buyers that say \"recommendations for\", \"alternative to\", \"looking for a good\", \"got burned by\" or \"has anyone used\" about the agency's services or competitors, scored for buying intent. Scans now unless the last scan was under 15 minutes ago. Returns the best posts with links. To act on one, go_to find_clients_reddit.",
    input_schema: { type: "object", properties: { rescan: { type: "boolean", description: "Scan again even if the last scan was recent" } } },
    describe: () => "Reading Reddit for buyers",
    run: async (input, ctx) => {
      const st = await redditState();
      const recent = st.lastScanAt && Date.now() - Date.parse(st.lastScanAt) < 15 * 60_000;
      let errors: string[] = st.lastErrors;
      if (!recent || input.rescan === true) errors = (await scanReddit(ctx.agentId === "copilot" ? "copilot" : `agent:${ctx.agentId}`)).errors;
      const fresh = (await redditState()).signals.filter((s) => s.status === "new").sort((a, b) => b.score - a.score).slice(0, 8);
      return {
        result: {
          posts: fresh.map((s) => ({
            post_id: s.id,
            subreddit: s.subreddit,
            title: s.title,
            posted_hours_ago: Math.round((Date.now() - Date.parse(s.createdAt)) / 3_600_000),
            score: s.score,
            why: s.reasons,
            summary: s.ai?.summary ?? null,
            business: s.ai?.business ?? null,
            url: s.url,
          })),
          errors,
          how_to_act: "Open Find clients → Reddit buyers: draft a public reply, save the poster as a lead, or email a business that named itself.",
        },
        summary: fresh.length ? `${fresh.length} people asking for what you sell` : "Nobody asking right now",
      };
    },
  },
  teach_ai_guide: {
    name: "teach_ai_guide",
    description: "Teach a lead's AI guide something it didn't know (an answer to a question it missed, a price, new hours, a promotion). Write it as plain facts or as Q: and A: lines.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" }, text: { type: "string" } }, required: ["lead_id", "text"] },
    describe: () => "Teaching the AI guide",
    run: async (input) => {
      if (!elevenEnabled()) return needsEleven;
      const lead = await guideLead(input);
      if (!lead) return noLead;
      if (!lead.guide) return { result: { error: "This lead has no AI guide." }, summary: "No guide" };
      const g = await addKnowledge(lead.id, str(input.text, 20_000) ?? "");
      return { result: { ok: true, knowledge_documents: g.knowledge.length }, summary: "Added to its knowledge" };
    },
  },
};

export const TOOLS: Record<ToolName, ToolDef> = {
  pipeline_summary: {
    name: "pipeline_summary",
    description: "Counts of leads per stage, pipeline value, hot leads, drafts waiting for approval and overdue tasks. Call this first to orient yourself.",
    input_schema: { type: "object", properties: {} },
    describe: () => "Reviewing the pipeline",
    run: async () => {
      const [leads, drafts, tasks] = await Promise.all([listLeads(), listDrafts(), listTasks()]);
      const byStage = Object.fromEntries(STAGES.map((s) => [s.id, leads.filter((l) => l.stage === s.id).length]));
      const open = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
      const now = Date.now();
      const result = {
        leads_by_stage: byStage,
        open_pipeline_value_per_month: open.reduce((a, l) => a + (l.value ?? 0), 0),
        won_value_per_month: leads.filter((l) => l.stage === "won").reduce((a, l) => a + (l.value ?? 0), 0),
        hot_new_leads: leads.filter((l) => l.stage === "new" && (l.score ?? 0) >= 70).length,
        stale_contacted: leads.filter((l) => l.stage === "contacted" && l.lastContactAt && now - Date.parse(l.lastContactAt) > 5 * 86400_000).length,
        drafts_awaiting_approval: drafts.filter((d) => d.status === "pending").length,
        open_tasks: tasks.filter((t) => !t.done).length,
        overdue_tasks: tasks.filter((t) => !t.done && t.due && Date.parse(t.due) < now).length,
      };
      return { result, summary: `${open.length} open leads, ${result.drafts_awaiting_approval} drafts waiting` };
    },
  },

  find_businesses: {
    name: "find_businesses",
    description:
      "Search for local businesses in a niche around a city (Google Maps if connected, otherwise OpenStreetMap and city licence lists). Audits their websites. Returns businesses with an opportunity score (0-100, higher = more need and ability to pay) and their biggest gaps. When the search runs on Google, each business comes back as its own website describes it (name, phone, email), with no rating or review count: Google's terms let the app keep nothing of Google's but an ID. Results are NOT saved; call save_leads with their keys.",
    input_schema: {
      type: "object",
      properties: {
        niche: { type: "string", description: "Niche id or plain words, e.g. 'dentist', 'med spa', 'roofer', 'hvac'" },
        location: { type: "string", description: "City and province or state, e.g. 'Toronto, ON', 'Halifax, NS' or 'Austin, TX'. Other countries: 'City, Country'." },
        limit: { type: "integer", description: "How many businesses to return, 5-40. Default 20." },
        audit_top: { type: "integer", description: "Audit the websites of this many results, 0-15. Default 10." },
        radius_km: { type: "integer", description: "Search radius for map search, 2-40 km. Default 12." },
      },
      required: ["niche", "location"],
    },
    describe: (i) => `Searching for ${resolveNiche(String(i.niche ?? "")).plural} near ${String(i.location ?? "")}`,
    run: async (input, ctx) => {
      const res = await findBusinesses({
        niche: String(input.niche ?? ""),
        location: String(input.location ?? ""),
        limit: int(input.limit, 5, 40, 20),
        audit: int(input.audit_top, 0, 15, 10),
        radiusKm: int(input.radius_km, 2, 40, 12),
      });
      for (const p of res.prospects) ctx.prospects.set(p.key, p);
      const audited = res.prospects.filter((p) => p.audit).length;
      return {
        result: {
          source: res.source === "google_places" ? "google_maps" : res.source,
          note: res.note ?? null,
          businesses: res.prospects.map((p) => ({
            key: p.key,
            name: p.name,
            address: p.address ?? null,
            website: domainOf(p.website) ?? null,
            phone: p.phone ?? null,
            rating: p.rating ?? null,
            reviews: p.reviewCount ?? null,
            score: p.score,
            audited: Boolean(p.audit),
            site_error: p.audit && !p.audit.reachable ? p.audit.error ?? "unreachable" : null,
            gaps: topSignals(p.signals, 4).map((s) => s.label),
            strengths: (p.signals ?? []).filter((s) => s.positive).map((s) => s.label),
            already_in_pipeline: Boolean(p.savedLeadId),
          })),
        },
        summary: `Found ${res.prospects.length} businesses${audited ? `, audited ${audited} websites` : ""}`,
      };
    },
  },

  audit_website: {
    name: "audit_website",
    description:
      "Fetch a business website and report what it has and lacks: HTTPS, mobile-friendliness, speed, online booking, chat, ad pixels, analytics, contact form, schema, socials, emails. If lead_id is given, the audit and its findings are saved on that lead.",
    input_schema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Website URL or domain" },
        lead_id: { type: "string", description: "Optional lead to attach the audit to" },
      },
      required: ["url"],
    },
    describe: (i) => `Auditing ${domainOf(String(i.url ?? "")) ?? String(i.url ?? "website")}`,
    run: async (input) => {
      const a = await auditWebsite(String(input.url ?? ""));
      const leadId = str(input.lead_id, 80);
      let signals = deriveSignals({ website: String(input.url), audit: a });
      if (leadId) {
        const lead = await getLead(leadId);
        if (lead) {
          const niche = getNiche(lead.niche);
          const base = { website: lead.website ?? String(input.url), phone: lead.phone, rating: lead.rating, reviewCount: lead.reviewCount, booking: niche?.booking, retainerMid: niche?.retainerMid, audit: a, source: lead.source };
          signals = deriveSignals(base);
          await updateLead(leadId, { audit: a, signals, score: scoreProspect(base, signals), email: lead.email ?? a.emails[0] });
        }
      }
      return {
        result: {
          reachable: a.reachable,
          error: a.error ?? null,
          https: a.https,
          mobile_friendly: a.mobileViewport,
          response_ms: a.responseMs ?? null,
          title: a.title ?? null,
          main_heading: a.h1 ?? null,
          booking: a.booking,
          chat: a.chat,
          ad_pixels: a.pixels,
          analytics: a.analytics,
          platform: a.cms ?? null,
          contact_form: a.hasContactForm,
          click_to_call: a.hasClickToCall,
          copyright_year: a.copyrightYear ?? null,
          socials: a.socials,
          emails_found: a.emails,
          findings: signals.map((s) => ({ finding: s.label, detail: s.detail, sells: s.pitch ?? null, positive: Boolean(s.positive) })),
        },
        summary: a.reachable ? `${signals.filter((s) => !s.positive).length} gaps found` : `Site didn't load (${a.error ?? "error"})`,
      };
    },
  },

  save_leads: {
    name: "save_leads",
    description:
      "Save businesses to the pipeline as new leads. Pass keys from find_businesses (preferred), or name + details for a business you found another way. Duplicates are skipped automatically.",
    input_schema: {
      type: "object",
      properties: {
        leads: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", description: "Key from find_businesses" },
              name: { type: "string" },
              niche: { type: "string" },
              website: { type: "string" },
              phone: { type: "string" },
              email: { type: "string" },
              address: { type: "string" },
              notes: { type: "string", description: "One sentence: why it's a fit and the best opening angle" },
            },
          },
        },
      },
      required: ["leads"],
    },
    describe: (i) => `Saving ${Array.isArray(i.leads) ? i.leads.length : 0} leads to the pipeline`,
    run: async (input, ctx) => {
      const items = Array.isArray(input.leads) ? (input.leads as Record<string, unknown>[]).slice(0, 40) : [];
      const notes = new Map<string, string>();
      const prospects: Prospect[] = [];
      for (const it of items) {
        const key = str(it.key, 200);
        const cached = key ? ctx.prospects.get(key) : undefined;
        let p: Prospect | undefined = cached;
        if (!p) {
          const name = str(it.name, 160);
          if (!name) continue;
          const niche = resolveNiche(str(it.niche, 60) ?? "custom");
          [p] = scoreAll(
            [{ key: `agent:${name}`, name, niche: niche.id, website: str(it.website, 300), phone: str(it.phone, 40), email: str(it.email, 120), address: str(it.address, 200), source: "agent" }],
            niche
          );
        }
        prospects.push(p);
        const note = str(it.notes, 500);
        if (note) notes.set(p.name, note);
      }
      const { saved, skipped } = await saveProspects(prospects, { createdBy: `agent:${ctx.agentId}` });
      for (const l of saved) {
        const note = notes.get(l.name);
        if (note) await updateLead(l.id, { notes: note }, `agent:${ctx.agentId}`);
      }
      return {
        result: { saved: saved.map((l) => ({ lead_id: l.id, name: l.name, score: l.score })), skipped },
        summary: `Saved ${saved.length}${skipped.length ? `, skipped ${skipped.length} duplicates` : ""}`,
      };
    },
  },

  list_leads: {
    name: "list_leads",
    description:
      "List leads in the pipeline, highest score first, with their stage, gaps, next step and pending drafts. Leads the owner saved from Google Maps without a name aren't listed: there is nothing to write to until the owner names them.",
    input_schema: {
      type: "object",
      properties: {
        stage: { type: "string", enum: STAGE_IDS, description: "Only this stage" },
        niche: { type: "string", description: "Only this niche" },
        min_score: { type: "integer", description: "Only leads scoring at least this" },
        without_pending_draft: { type: "boolean", description: "Skip leads that already have a draft waiting" },
        limit: { type: "integer", description: "Max results, default 15" },
      },
    },
    describe: (i) => `Looking at ${i.stage ? `${String(i.stage)} ` : ""}leads`,
    run: async (input) => {
      const [leads, drafts] = await Promise.all([listLeads(), listDrafts()]);
      const pending = new Map<string, number>();
      for (const d of drafts) if (d.status === "pending" && d.leadId) pending.set(d.leadId, (pending.get(d.leadId) ?? 0) + 1);
      const stage = str(input.stage, 20) as Stage | undefined;
      const niche = str(input.niche, 40);
      const minScore = typeof input.min_score === "number" ? input.min_score : undefined;
      // Saved from Google with nothing but an ID: not workable until the owner names it.
      const nameless = leads.filter((l) => l.unnamed).length;
      let rows = leads.filter(
        (l) =>
          !l.unnamed &&
          (!stage || l.stage === stage) &&
          (!niche || l.niche === niche || resolveNiche(niche).id === l.niche) &&
          (minScore === undefined || (l.score ?? 0) >= minScore) &&
          (!input.without_pending_draft || !pending.get(l.id))
      );
      rows = rows.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, int(input.limit, 1, 50, 15));
      const note = nameless ? `${nameless} more ${nameless === 1 ? "lead was" : "leads were"} saved from Google Maps without a name and ${nameless === 1 ? "isn't" : "aren't"} listed: the owner names ${nameless === 1 ? "it" : "them"} first.` : undefined;
      return { result: { count: rows.length, leads: rows.map((l) => compactLead(l, pending.get(l.id) ?? 0)), ...(note ? { note } : {}) }, summary: `${rows.length} leads` };
    },
  },

  get_lead: {
    name: "get_lead",
    description: "Everything about one lead: contact details, audit findings, notes, next step and drafts.",
    input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] },
    describe: () => "Reading a lead",
    run: async (input) => {
      const lead = await getLead(String(input.lead_id ?? ""));
      if (!lead) return { result: { error: "No lead with that id" }, summary: "Lead not found" };
      const drafts = (await listDrafts()).filter((d) => d.leadId === lead.id);
      const niche = getNiche(lead.niche);
      return {
        result: {
          ...compactLead(lead, drafts.filter((d) => d.status === "pending").length),
          contact_name: lead.contactName ?? null,
          address: lead.address ?? null,
          notes: lead.notes ?? null,
          findings: (lead.signals ?? []).map((s) => ({ finding: s.label, detail: s.detail, sells: s.pitch ?? null, positive: Boolean(s.positive) })),
          audited: Boolean(lead.audit),
          site_title: lead.audit?.title ?? null,
          drafts: drafts.slice(0, 5).map((d) => ({ channel: d.channel, status: d.status, subject: d.subject ?? null, created: d.createdAt })),
          niche_context: niche ? { pain_points: niche.painPoints, offers_that_work: niche.offers, typical_retainer: niche.retainer } : null,
        },
        summary: lead.name,
      };
    },
  },

  update_lead: {
    name: "update_lead",
    description: "Update a lead: stage, next step, contact name, email, or append a note. Only change the stage when the data clearly supports it.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        stage: { type: "string", enum: STAGE_IDS },
        next_step: { type: "string" },
        contact_name: { type: "string" },
        email: { type: "string" },
        append_note: { type: "string" },
      },
      required: ["lead_id"],
    },
    describe: (i) => (i.stage ? `Moving a lead to ${String(i.stage)}` : "Updating a lead"),
    run: async (input, ctx) => {
      const lead = await getLead(String(input.lead_id ?? ""));
      if (!lead) return { result: { error: "No lead with that id" }, summary: "Lead not found" };
      const patch: Partial<Lead> = {};
      const stage = str(input.stage, 20) as Stage | undefined;
      if (stage && STAGE_IDS.includes(stage)) patch.stage = stage;
      if (str(input.next_step)) patch.nextStep = str(input.next_step, 300);
      if (str(input.contact_name)) patch.contactName = str(input.contact_name, 120);
      if (str(input.email)) patch.email = str(input.email, 160);
      const note = str(input.append_note, 800);
      if (note) patch.notes = [lead.notes, note].filter(Boolean).join("\n");
      const updated = await updateLead(lead.id, patch, `agent:${ctx.agentId}`);
      return { result: { ok: true, lead_id: updated.id, stage: updated.stage, next_step: updated.nextStep ?? null }, summary: updated.name };
    },
  },

  draft_message: {
    name: "draft_message",
    description:
      "Save an outreach message as a DRAFT for the owner to approve. Nothing is sent. Channels: email (needs subject), sms, dm, call (a call script).",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        channel: { type: "string", enum: ["email", "sms", "dm", "call"] },
        subject: { type: "string", description: "Email subject, under 50 characters" },
        body: { type: "string" },
        rationale: { type: "string", description: "One sentence on why this message and angle" },
      },
      required: ["lead_id", "channel", "body"],
    },
    describe: (i) => `Drafting ${i.channel === "email" ? "an email" : i.channel === "sms" ? "a text" : i.channel === "dm" ? "a DM" : "a call script"}`,
    run: async (input, ctx) => {
      const lead = await getLead(String(input.lead_id ?? ""));
      if (!lead) return { result: { error: "No lead with that id" }, summary: "Lead not found" };
      assertNamed(lead);
      const channel = (["email", "sms", "dm", "call"].includes(String(input.channel)) ? input.channel : "email") as "email" | "sms" | "dm" | "call";
      const body = str(input.body, 4000);
      if (!body) return { result: { error: "body is required" }, summary: "Empty draft" };
      const d = await createDraft({
        leadId: lead.id,
        channel,
        subject: str(input.subject, 120),
        body,
        rationale: str(input.rationale, 300),
        createdBy: `agent:${ctx.agentId}`,
        runId: ctx.runId,
      });
      return { result: { ok: true, draft_id: d.id, to: d.to ?? null, note: d.to ? undefined : "No address on file; the owner will add one before sending." }, summary: `For ${lead.name}` };
    },
  },

  create_ad_campaign: {
    name: "create_ad_campaign",
    description:
      "Write and save a full ad campaign for one business (Meta ads, Google search ads, short video scripts, landing page copy and a creative card). Give a tight brief with real facts you found; the writer won't invent facts.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "Lead in the pipeline, if any" },
        business_name: { type: "string" },
        niche: { type: "string" },
        location: { type: "string" },
        website: { type: "string" },
        goal: { type: "string", description: "e.g. 'Book first-time Botox consults'" },
        offer: { type: "string", description: "The single strongest offer" },
        research_notes: { type: "string", description: "Concrete facts: services, prices/specials they advertise, what reviews praise, competitor offers" },
      },
      required: ["business_name", "goal"],
    },
    describe: (i) => `Building an ad campaign for ${String(i.business_name ?? "a business")}`,
    run: async (input, ctx) => {
      const lead = str(input.lead_id, 80) ? await getLead(String(input.lead_id)) : undefined;
      if (lead) assertNamed(lead);
      const brief = {
        leadId: lead?.id,
        businessName: str(input.business_name, 160) ?? lead?.name ?? "Business",
        niche: lead?.niche ?? resolveNiche(str(input.niche, 60) ?? "").id,
        location: str(input.location, 120) ?? lead?.city ?? lead?.address,
        website: str(input.website, 300) ?? lead?.website,
        goal: str(input.goal, 200) ?? "Get more booked appointments",
        offer: str(input.offer, 300),
        research: str(input.research_notes, 4000),
        rating: lead?.rating,
        reviewCount: lead?.reviewCount,
        audit: lead?.audit,
      };
      const content = (await writingReady()) ? await generateCampaign(brief, await getProfile()) : templateCampaign(brief);
      const c = await saveCampaign(toCampaign(content, brief, `agent:${ctx.agentId}`));
      return {
        result: {
          ok: true,
          campaign_id: c.id,
          strategy: c.strategy.summary,
          meta_headlines: c.meta.map((m) => m.headline),
          google_headlines_sample: c.google.headlines.slice(0, 5),
          creative_headline: c.creative.headline,
        },
        summary: `Saved "${c.creative.headline}"`,
      };
    },
  },

  create_task: {
    name: "create_task",
    description: "Create a to-do for the owner, optionally tied to a lead, due in N days.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Clear, actionable, under 80 characters" },
        lead_id: { type: "string" },
        due_in_days: { type: "integer", description: "0 = today" },
      },
      required: ["title"],
    },
    describe: (i) => `Adding task: ${str(i.title, 60) ?? ""}`,
    run: async (input, ctx) => {
      const title = str(input.title, 160);
      if (!title) return { result: { error: "title is required" }, summary: "No title" };
      const days = int(input.due_in_days, 0, 60, 1);
      const due = new Date(Date.now() + days * 86400_000);
      due.setHours(17, 0, 0, 0);
      const t = await createTask({ title, leadId: str(input.lead_id, 80), due: due.toISOString(), createdBy: `agent:${ctx.agentId}` });
      return { result: { ok: true, task_id: t.id, due: t.due }, summary: title };
    },
  },

  list_tasks: {
    name: "list_tasks",
    description: "List the owner's open tasks (and done ones if asked), with due dates.",
    input_schema: { type: "object", properties: { include_done: { type: "boolean" } } },
    describe: () => "Checking the to-do list",
    run: async (input) => {
      const tasks = (await listTasks()).filter((t) => input.include_done || !t.done).slice(0, 40);
      return {
        result: { tasks: tasks.map((t) => ({ task_id: t.id, title: t.title, lead_id: t.leadId ?? null, due: t.due ?? null, done: t.done })) },
        summary: `${tasks.length} tasks`,
      };
    },
  },

  research_web: {
    name: "research_web",
    description:
      "Research a question on the live web (Claude's web search, or a Firecrawl search that returns the top pages to read). Use for facts about a specific business (services, specials, reviews, owner name, whether a website exists) or a local market. Ask one focused question.",
    input_schema: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
    describe: (i) => `Researching: ${str(i.question, 80) ?? ""}`,
    run: async (input) => {
      const q = str(input.question, 600);
      if (!q) return { result: { error: "question is required" }, summary: "No question" };
      if (claudeEnabled() && (await webResearchReady())) {
        try {
          const r = await claudeOnly(() => researchWeb(q));
          return { result: { answer: r.answer.slice(0, 6000), sources: r.sources }, summary: `${r.sources.length} sources` };
        } catch (err) {
          // Claude can't work at all (out of credits, key refused): the other way to research may still.
          if (!claudeBlock(err)) throw err;
        }
      }
      if (firecrawlEnabled()) {
        const r = await fcResearch(q);
        return {
          result: { answer: null, note: "Search results to read: answer from them, and name the page you used.", results: r.results },
          summary: `${r.results.length} pages read`,
        };
      }
      return {
        result: { error: claudeEnabled() ? "Web research is off while the ElevenLabs agent does the AI work, unless Firecrawl is connected. Carry on without it." : "Web research needs Claude or Firecrawl connected. Carry on without it." },
        summary: "Web research isn't available",
      };
    },
  },
  trading_lab: {
    name: "trading_lab",
    description:
      "Everything in the Trading lab, read-only, in plain words: the settings and house rules, each research step's state and results (prices, asset study, honesty checks, the Core, the short-term funnel, the portfolio, the quarterly repick, the locked-test ledger), the lineup and the bench, and the paper bot: on or off, paused or stopped, the paper account's value, what it holds and its stop orders, the orders for the next open, its last runs, its own checks and safety limits, the schedule, whether alerts reach Telegram, its fills and its log. Start with part overview. It can't change or press anything.",
    input_schema: {
      type: "object",
      properties: {
        part: {
          type: "string",
          enum: [...REPORT_PARTS],
          description: "overview (the default: where everything stands and what needs a look), settings (the settings and house rules), research (every step's results, the lineup and the ledger), bot (the paper bot in full), log (what the bot wrote down), or everything.",
        },
      },
    },
    describe: () => "Reading the Trading lab",
    run: async (input) => {
      const part = partOf(input.part);
      return { result: await readTradingLab(part), summary: part === "overview" ? "Read the Trading lab" : `Read the Trading lab (${part})` };
    },
  },
  ...GUIDE_TOOLS,
  ...MAIL_TOOLS,
};

export function toolsFor(names: ToolName[]): ToolDef[] {
  return names.map((n) => TOOLS[n]);
}

/** Run a tool and always return a string result plus an error flag. */
export async function executeTool(name: string, input: unknown, ctx: ToolContext, allowed: ToolName[]): Promise<{ text: string; isError: boolean; summary: string }> {
  const tool = (allowed as string[]).includes(name) ? TOOLS[name as ToolName] : undefined;
  if (!tool) return { text: JSON.stringify({ error: `Unknown tool ${name}` }), isError: true, summary: "Unknown tool" };
  const args = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  try {
    const { result, summary } = await tool.run(args, ctx);
    const text = JSON.stringify(result);
    return { text: text.length > 60_000 ? text.slice(0, 60_000) : text, isError: false, summary };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { text: JSON.stringify({ error: msg }), isError: true, summary: msg };
  }
}
