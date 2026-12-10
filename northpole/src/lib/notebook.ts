import { z } from "zod";

/**
 * Santa's Notebook: what the parent tells Santa before the call.
 * Shared by the browser (form, call) and the tests. It never touches our
 * server: it lives on the parent's device and goes straight to the voice
 * agent as dynamic variables when the call starts.
 */

export const AGE_RANGES = {
  "2-4": { label: "2–4", spoken: "2 to 4" },
  "5-7": { label: "5–7", spoken: "5 to 7" },
  "8+": { label: "8+", spoken: "8 and up" },
} as const;
export type AgeRange = keyof typeof AGE_RANGES;

export const ADVENTURES = {
  workshop: { title: "The Workshop", place: "Santa's Workshop", spoken: "Toy Workshop", fr: "l'atelier des jouets" },
  barn: { title: "Reindeer Barn", place: "The Reindeer Barn", spoken: "Reindeer Barn", fr: "l'étable des rennes" },
  hangar: { title: "Sleigh Hangar", place: "The Sleigh Hangar", spoken: "Sleigh Hangar", fr: "le hangar du traîneau" },
} as const;
export type Adventure = keyof typeof ADVENTURES;

export const LANGUAGES = { en: "English", fr: "Français" } as const;
export type Language = keyof typeof LANGUAGES;

export const AI_STYLES = {
  magic: "Keep the magic",
  direct: "Tell them plainly",
} as const;
export type AiStyle = keyof typeof AI_STYLES;

export const LIMITS = {
  childName: 24,
  proudMoment: 140,
  extraDetails: 200,
  avoidTopics: 140,
  giftHint: 80,
} as const;

// Control characters, zero-width and bidi-override characters, line/paragraph separators.
const CONTROL_CHARS = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069]", "g");

/**
 * Makes parent-typed text safe to hand to the agent: no control characters,
 * no template braces or angle brackets, no runs of whitespace, capped length.
 */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFC")
    .replace(CONTROL_CHARS, " ")
    .replace(/[{}<>\[\]`\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;

const text = (max: number) => z.preprocess((v) => cleanText(v, max), z.string());

export const notebookSchema = z.object({
  childName: z.preprocess(
    (v) => cleanText(v, LIMITS.childName),
    z
      .string()
      .min(1, "Add the name Santa should use.")
      .regex(NAME_RE, "Letters only, please: a first name or nickname."),
  ),
  ageRange: z.enum(Object.keys(AGE_RANGES) as [AgeRange, ...AgeRange[]]),
  proudMoment: text(LIMITS.proudMoment),
  adventure: z.enum(Object.keys(ADVENTURES) as [Adventure, ...Adventure[]]),
  extraDetails: text(LIMITS.extraDetails).default(""),
  avoidTopics: text(LIMITS.avoidTopics).default(""),
  giftHint: text(LIMITS.giftHint).default(""),
  language: z.enum(Object.keys(LANGUAGES) as [Language, ...Language[]]).default("en"),
  aiStyle: z.enum(Object.keys(AI_STYLES) as [AiStyle, ...AiStyle[]]).default("magic"),
});

export type Notebook = z.infer<typeof notebookSchema>;

export const EMPTY_NOTEBOOK: Notebook = {
  childName: "",
  ageRange: "5-7",
  proudMoment: "",
  adventure: "workshop",
  extraDetails: "",
  avoidTopics: "",
  giftHint: "",
  language: "en",
  aiStyle: "magic",
};

export function parseNotebook(input: unknown): { ok: true; notebook: Notebook } | { ok: false; errors: Record<string, string> } {
  const result = notebookSchema.safeParse(input);
  if (result.success) return { ok: true, notebook: result.data };
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

/** Nights left until Christmas morning, counted from the local calendar date. */
export function sleepsUntilChristmas(now: Date): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const christmas = Date.UTC(now.getFullYear(), 11, 25);
  return Math.max(0, Math.round((christmas - today) / 86_400_000));
}

function spokenToday(now: Date, language: Language): string {
  return now.toLocaleDateString(language === "fr" ? "fr-CA" : "en-CA", { weekday: "long", month: "long", day: "numeric" });
}

const orNone = (s: string) => (s ? s : "none");

/** The variables the Santa agent's prompt reads ({{child_name}} and friends). */
export function toDynamicVariables(nb: Notebook, now: Date): Record<string, string> {
  const sleeps = sleepsUntilChristmas(now);
  const afterChristmas = now.getMonth() === 11 && now.getDate() > 25;
  return {
    child_name: nb.childName,
    age_range: AGE_RANGES[nb.ageRange].spoken,
    proud_moment: orNone(nb.proudMoment),
    adventure: ADVENTURES[nb.adventure].spoken,
    extra_details: orNone(nb.extraDetails),
    avoid_topics: orNone(nb.avoidTopics),
    gift_hint: orNone(nb.giftHint),
    today: spokenToday(now, nb.language),
    sleeps_until_christmas: afterChristmas ? "Christmas has just passed" : sleeps === 0 ? "none: it's Christmas Day" : String(sleeps),
    ai_question_style: nb.aiStyle,
  };
}

/** Santa's opening line, personalised so the magic lands in the first second. */
export function firstMessage(nb: Notebook): string {
  const name = nb.childName;
  if (nb.language === "fr") {
    const where = ADVENTURES[nb.adventure].fr;
    return `Ho ho ho! Joyeux Noël! C'est le Père Noël qui t'appelle du pôle Nord, directement depuis ${where}! Est-ce que c'est bien ${name} au téléphone?`;
  }
  const where = {
    workshop: "my Toy Workshop, where the elves are hammering away",
    barn: "the Reindeer Barn, and the reindeer are all listening",
    hangar: "the Sleigh Hangar, right beside my big red sleigh",
  }[nb.adventure];
  return `Ho ho ho! Merry Christmas! This is Santa Claus, calling all the way from the North Pole. I'm in ${where}. Is that really ${name} on the line?`;
}
