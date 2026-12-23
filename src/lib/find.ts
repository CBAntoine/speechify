/**
 * Small ranked text search that forgives typos and speech-recognition slips
 * ("gel horn" → Gellhorn, "marble hotel" → Marbelle Hotel). Shared by the map's
 * search box, the on-device guide and the route planner.
 *
 * Pure on purpose: no aliases, no runtime imports, erasable types only, so
 * Node's test runner can load it as is.
 */

export interface IndexField {
  text: string | undefined;
  /** How much a match in this field counts. The name should weigh the most. */
  weight: number;
  /** Marks the field that names the thing (used to reward "said the whole name"). */
  name?: boolean;
}

export interface Hit<T> {
  ref: T;
  score: number;
  /** Share of the query's meaningful words this result explains, 0–1. */
  coverage: number;
  /** Share of the result's own name that was said, 0–1. */
  nameCoverage: number;
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']s\b/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    // One word, or somebody after a jet gets a dog on a jet ski.
    .replace(/\bjet ski/g, "jetski")
    // Same here, or the 4 in "GTA 4" finds Station 4.
    .replace(/\b(?:gta|grand theft auto) (?:5|v|five)\b/g, "gta5")
    .replace(/\b(?:gta|grand theft auto) (?:4|iv|four)\b/g, "gta4")
    .replace(/\b(?:gta|grand theft auto) (?:3|iii|three)\b/g, "gta3")
    .trim();
}

/** "Where's the nest?" → "where is the nest". Keeps the words the patterns below look for. */
export function plainText(raw: string): string {
  return normalize(
    raw
      .replace(/[’`]/g, "'")
      .replace(/\b(what|where|how|who|when|it|that|there|here|he|she)'s\b/gi, "$1 is")
      .replace(/\b(i|you|we|they)'ve\b/gi, "$1 have")
      .replace(/\b(i)'m\b/gi, "$1 am")
      .replace(/\b(i|you|we|they|it)'ll\b/gi, "$1 will")
      .replace(/\b(i|you|we|they)'d\b/gi, "$1 would")
      .replace(/\blet's\b/gi, "let us")
      .replace(/n't\b/gi, "nt")
      .replace(/(\d)\s*%/g, "$1 percent")
      .replace(/\bgta ?\+/gi, "gta plus ")
      .replace(/&/g, " and "),
  )
    .replace(/\bpay (and|in|an|n)? ?sprays?\b/g, "pay n spray")
    .replace(/\btattoo parlou?rs?\b/g, "tattoo shop")
    .replace(/\bbarber ?shops?\b/g, "hair salon");
}

/** Light plural folding: "murals" and "mural" are the same word to a player. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(x|ch|sh|ss|zz)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Words that carry no meaning for finding a place or a tip. */
const STOP = new Set(
  (
    "a an the and or but of to in on at by for from with without into onto over under near around about is are was were be been am " +
    "do does did can could would should will shall may might must have has had i im ive me my mine you your u we our it its this that " +
    "these those there here where what whats when which who whos how why some any all every each other one ones thing things stuff " +
    "please hey hi hello ok okay so just like really very much more most tell show find get give go take bring let lets want wanna " +
    "need know see look looking think say said gta gta6 vi six game leonida sol please exactly actually anywhere somewhere now"
  ).split(" "),
);

/** A text as stems with a space on both ends, so one can be looked up inside another word for word. */
export const asStems = (s: string): string => ` ${normalize(s).split(" ").map(stem).join(" ")} `;

/** What was asked for, without the little words around it: "where is the zombie bobber" → " zombie bobber ". */
export function phraseOf(q: string): string {
  const words = normalize(q).split(" ");
  // "The gold mine" ends in a word that is usually a little one.
  const idle = (w: string) => w !== "mine" && STOP.has(w);
  while (words.length && idle(words[0])) words.shift();
  while (words.length && idle(words[words.length - 1])) words.pop();
  return words.length ? asStems(words.join(" ")) : "";
}

/** Different words players use for the same thing. Looked up after an exact match fails or as a softer extra. */
const SYNONYMS: Record<string, string[]> = {
  cop: ["police"],
  fed: ["police"],
  wanted: ["police", "star"],
  heat: ["police"],
  cash: ["money"],
  dough: ["money"],
  rich: ["money"],
  gun: ["weapon"],
  rifle: ["weapon"],
  weapon: ["gun"],
  ufo: ["alien"],
  alien: ["ufo"],
  extraterrestrial: ["alien"],
  bigfoot: ["skunk", "ape"],
  sasquatch: ["bigfoot", "skunk"],
  ghost: ["haunted", "ghostly"],
  haunted: ["ghost"],
  gator: ["alligator"],
  alligator: ["gator"],
  chopper: ["helicopter"],
  motorbike: ["motorcycle", "bike"],
  motorcycle: ["motorbike", "bike"],
  bike: ["motorcycle", "bicycle"],
  devil: ["satan", "hell", "demon"],
  satan: ["hell", "devil"],
  automobile: ["car"],
  car: ["vehicle"],
  vehicle: ["car"],
  code: ["combination"],
  combination: ["code"],
  combo: ["code", "combination"],
  health: ["hp"],
  hidden: ["secret"],
  shop: ["store"],
  store: ["shop"],
  parlor: ["shop", "salon"],
  parlour: ["shop", "salon"],
  barber: ["salon", "haircut"],
  haircut: ["salon", "hairstyle"],
  airfield: ["airstrip", "airport"],
  jet: ["plane"],
  aircraft: ["plane"],
  fish: ["fishing"],
  fishing: ["fish"],
  hunt: ["hunting"],
  dance: ["dancing"],
  swim: ["swimming"],
  dive: ["diving"],
};

export const contentWords = (s: string): string[] =>
  normalize(s)
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .map(stem);

/**
 * The map underneath is real Florida, so people use its names too. Each of these sits on its
 * in-game counterpart in places.json.
 */
const REAL_NAMES: [RegExp, string][] = [
  [/\bmiami beach\b/g, "vice beach"],
  [/\bsouth beach\b/g, "ocean beach"],
  [/\bmiami\b(?! (ave|avenue|river|gardens|lakes|springs|shores|dade|vice|heat|dolphins|hurricanes)\b)/g, "vice city"],
  [/\b(the )?everglades\b(?! city\b)/g, "grassrivers"],
  [/\b(the )?florida keys\b/g, "leonida keys"],
  [/\bkey largo\b/g, "key lento"],
  [/\bkey biscayne\b/g, "catalan key"],
  [/\blittle havana\b/g, "little cuba"],
  [/\bcoconut grove\b/g, "peacock bay"],
  [/\bbrickell\b(?! (ave|avenue|bay)\b)/g, "tequesta"],
  [/\bwynwood\b/g, "stockyard"],
  [/\b(lake )?okeechobee\b/g, "lake leonida"],
  [/\bpanama city\b(?! beach\b)/g, "port gellhorn"],
  [/\bnaples\b/g, "capri"],
];

/** "What's in Miami?" → "what's in vice city?". Expects lowercase text without punctuation. */
export const gameNames = (t: string): string => REAL_NAMES.reduce((s, [re, name]) => s.replace(re, name), t);

const GAME_NAMES: [RegExp, string][] = [
  [/\bvice beach\b/gi, "Miami Beach"],
  [/\bocean beach\b/gi, "South Beach"],
  [/\bvice city\b/gi, "Miami"],
  [/\bkey lento\b/gi, "Key Largo"],
  [/\bcatalan key\b/gi, "Key Biscayne"],
  [/\blittle cuba\b/gi, "Little Havana"],
  [/\bpeacock bay\b/gi, "Coconut Grove"],
  [/\bport gellhorn\b/gi, "Panama City"],
  [/\bcapri\b/gi, "Naples"],
  [/\bhamlet\b/gi, "Homestead"],
  [/\bleonida\b/gi, "Florida"],
];

/** The other way round, for looking up a real address: "1200 Collins Ave, Vice Beach" is in Miami Beach. */
export const realAddress = (t: string): string => GAME_NAMES.reduce((s, [re, name]) => s.replace(re, name), t);

/** Edit distance with an early exit once it passes `max` (counts a swapped pair as one slip). */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

const slack = (len: number) => (len >= 8 ? 2 : len >= 5 ? 1 : 0);

/**
 * Finds a multi-word name inside a sentence even when it was heard wrong or split
 * up: "port gel horn" contains "Port Gellhorn". Returns the words that matched.
 */
export function nameInText(text: string, name: string): { said: string; slips: number } | null {
  const parts = normalize(name).split(" ");
  const target = parts.join("");
  if (target.length < 5) return null;
  // The Y is what makes "Y Hotel" a name. "Hotel" and "a hotel" are any hotel, not that name heard wrong.
  const long = (ws: string[]) => ws.filter((w) => w.length > 1).join("");
  const without = parts.some((w) => w.length === 1) ? long(parts) : null;
  const max = target.length >= 9 ? 2 : 1;
  const words = normalize(text).split(" ").filter(Boolean);
  let best: { said: string; slips: number } | null = null;
  for (let i = 0; i < words.length; i++) {
    let joined = "";
    for (let j = i; j < Math.min(words.length, i + 5); j++) {
      joined += words[j];
      if (joined.length > target.length + max) break;
      if (joined.length < target.length - max) continue;
      if (without && joined !== target && long(words.slice(i, j + 1)) === without) continue;
      const slips = editDistance(joined, target, max);
      if (slips <= max && (!best || slips < best.slips)) best = { said: words.slice(i, j + 1).join(" "), slips };
    }
  }
  return best;
}

interface Posting {
  doc: number;
  weight: number;
  inName: boolean;
}

export class TextIndex<T> {
  private readonly refs: T[] = [];
  private readonly postings = new Map<string, Posting[]>();
  private readonly nameWords: string[][] = [];
  private readonly expansions = new Map<string, { word: string; quality: number }[]>();

  constructor(items: readonly T[], fields: (item: T) => IndexField[]) {
    items.forEach((item, doc) => {
      this.refs.push(item);
      const best = new Map<string, { weight: number; inName: boolean }>();
      const names: string[] = [];
      for (const f of fields(item)) {
        if (!f.text) continue;
        for (const w of contentWords(f.text)) {
          const seen = best.get(w);
          if (!seen || f.weight > seen.weight) best.set(w, { weight: f.weight, inName: !!f.name || !!seen?.inName });
          else if (f.name) seen.inName = true;
          if (f.name && !names.includes(w)) names.push(w);
        }
      }
      this.nameWords.push(names);
      for (const [w, v] of best) {
        const list = this.postings.get(w);
        if (list) list.push({ doc, ...v });
        else this.postings.set(w, [{ doc, ...v }]);
      }
    });
  }

  private idf(word: string): number {
    const df = this.postings.get(word)?.length ?? 0;
    return Math.log(1 + (this.refs.length - df + 0.5) / (df + 0.5));
  }

  /** Known words this query word could mean, best guess first. */
  private expand(word: string): { word: string; quality: number }[] {
    const cached = this.expansions.get(word);
    if (cached) return cached;
    const out = new Map<string, number>();
    if (this.postings.has(word)) out.set(word, 1);
    for (const s of SYNONYMS[word] ?? []) if (this.postings.has(s)) out.set(s, out.size ? 0.45 : 0.85);
    if (!this.postings.has(word) && word.length >= 4) {
      let bestQ = 0;
      const near: { word: string; quality: number }[] = [];
      const max = slack(word.length);
      for (const v of this.postings.keys()) {
        if (v.length < 4) continue;
        let q = 0;
        if ((v.startsWith(word) && v.length - word.length <= 4) || (word.startsWith(v) && word.length - v.length <= (v.length > 4 ? 3 : 2))) q = 0.85;
        else if (max && v[0] === word[0]) {
          // Two slips are fine in a long word; in a shorter one the start has to agree ("marble" → marbelle).
          const room = max === 1 && word.length >= 6 && v.length >= 8 && v.slice(0, 4) === word.slice(0, 4) ? 2 : max;
          const d = editDistance(word, v, room);
          if (d <= room) q = d === 1 ? 0.78 : 0.66;
        } else if (max === 2) {
          // Speech recognition also gets first letters wrong ("Calaga" for Kalaga).
          if (editDistance(word, v, 1) <= 1) q = 0.6;
        } else if (word.length >= 6 && editDistance(word, v, 1) <= 1) q = 0.6;
        if (q) {
          near.push({ word: v, quality: q });
          if (q > bestQ) bestQ = q;
        }
      }
      for (const n of near) if (n.quality >= bestQ - 0.01 && (out.get(n.word) ?? 0) < n.quality) out.set(n.word, n.quality);
    }
    const list = [...out].map(([w, quality]) => ({ word: w, quality })).sort((a, b) => b.quality - a.quality);
    if (this.expansions.size > 4000) this.expansions.clear();
    this.expansions.set(word, list);
    return list;
  }

  /** True when any indexed text uses this word (or something one slip away). */
  knows(word: string): boolean {
    return this.expand(stem(normalize(word))).length > 0;
  }

  search(query: string, opts: { limit?: number; filter?: (ref: T) => boolean; minCoverage?: number } = {}): Hit<T>[] {
    const raw = contentWords(query);
    if (!raw.length) return [];

    // "gel horn" → "gelhorn": join neighbours the index doesn't know apart but does know together.
    const words: string[] = [];
    for (let i = 0; i < raw.length; i++) {
      const pair = i + 1 < raw.length ? raw[i] + raw[i + 1] : "";
      const bothKnown = pair && this.postings.has(raw[i]) && this.postings.has(raw[i + 1]);
      if (pair && !bothKnown && this.expand(pair).some((e) => e.quality >= 0.66)) {
        words.push(pair);
        i++;
      } else words.push(raw[i]);
    }

    let total = 0;
    const score = new Map<number, number>();
    const covered = new Map<number, number>();
    const named = new Map<number, Set<string>>();
    const unknownWeight = Math.log(1 + this.refs.length) * 0.5;

    for (const w of new Set(words)) {
      const options = this.expand(w);
      if (!options.length) {
        total += unknownWeight;
        continue;
      }
      // A word counts for as much as it's rare itself. Its synonyms' rarity only matters when the word isn't here:
      // otherwise "free car" would never be fully explained by an entry that says "free car".
      const strongest = Math.max(...(this.postings.has(w) ? [w] : options.map((o) => o.word)).map((x) => this.idf(x)));
      total += strongest;
      const bestHere = new Map<number, { s: number; c: number }>();
      for (const o of options) {
        const idf = this.idf(o.word);
        for (const p of this.postings.get(o.word)!) {
          const s = idf * o.quality * p.weight;
          const c = Math.min(idf, strongest) * o.quality;
          const prev = bestHere.get(p.doc);
          if (!prev || s > prev.s) bestHere.set(p.doc, { s, c });
          if (p.inName) {
            const set = named.get(p.doc) ?? new Set<string>();
            set.add(o.word);
            named.set(p.doc, set);
          }
        }
      }
      for (const [doc, v] of bestHere) {
        score.set(doc, (score.get(doc) ?? 0) + v.s);
        covered.set(doc, (covered.get(doc) ?? 0) + v.c);
      }
    }

    const hits: Hit<T>[] = [];
    for (const [doc, s] of score) {
      const ref = this.refs[doc];
      if (opts.filter && !opts.filter(ref)) continue;
      const coverage = Math.min(1, (covered.get(doc) ?? 0) / Math.max(1e-9, total));
      if (coverage < (opts.minCoverage ?? 0.3)) continue;
      const names = this.nameWords[doc];
      const nameTotal = names.reduce((n, w) => n + this.idf(w), 0);
      const nameHit = names.reduce((n, w) => n + (named.get(doc)?.has(w) ? this.idf(w) : 0), 0);
      const nameCoverage = nameTotal ? nameHit / nameTotal : 0;
      hits.push({ ref, coverage, nameCoverage, score: s * (0.35 + 0.65 * coverage) * (0.75 + 0.5 * nameCoverage) });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, opts.limit ?? 50);
  }
}
