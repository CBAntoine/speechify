/**
 * The questions everyone asks about the game itself: how long it is, what it runs on, how big the map is.
 * The answers are in data/basics.json. This only decides which of them a question is after.
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { contentWords } from "./find.ts";
import type { GuideContext, Plan } from "./guide-brain";
import type { Basic, BasicsFile } from "./types";

export const BASICS_PAGE = "/gta-6-faq";

const words = (s: string) => new Set(contentWords(s));

interface Topic {
  id: string;
  /** What the question has to say. */
  ask: RegExp;
  /** The same with only "it" for the game, so it counts when nothing else is open. */
  it?: RegExp;
  not?: RegExp;
  /** Said instead of the entry's own answer, when the question comes at it from another side. */
  say?: string;
  /** Every other word that may be in it. One word too many and it's about something else: "how many missions does Brian have?" */
  with: Set<string>;
}

/** Words that can be in any of these questions. */
const ANY = words(
  "6 as than games rockstar official officially confirmed announced yet already ever still total altogether overall currently today new version play playing player single grand theft auto ps5 xbox playstation console series x s possible able allowed",
);

const GAME = "(?:the |this )?(?:game|gta(?: ?(?:6|vi|six))?|grand theft auto(?: 6| vi| six)?)";
const FRIEND = "(?:friends?|buddy|buddies|mates?|girlfriend|boyfriend|wife|husband|partner|brother|sister|kids?|son|daughter|person|people|someone|players?)";
const re = (s: string) => new RegExp(s);

/** The first one that fits wins, so "when does Online come out on PC" is about Online and "when does it come out on PC" about PC. */
const TOPICS: Topic[] = [
  {
    id: "online",
    ask: /\b(online|multi ?player|cross ?(play|platform))\b/,
    not: /\b(need|have|must|requires?|always|without)\b.*\bonline\b|^(are|r) (you|we)\b|\bam i\b/,
    with: words("online multiplayer multi cross crossplay platform mode come coming out release released date launch launching start starting begin free wait long soon until beta friend friends year month day work working"),
  },
  {
    id: "pc",
    ask: /\bpc\b|\bsteam( deck)?\b|\b(on|for) (a |an |my |the )?(computer|laptop|mac|macbook|windows|epic)\b/,
    not: /^where is (the |a |my )?(pc|computer)$/,
    with: words(
      "pc steam deck computer laptop mac macbook windows epic games store port come coming out release released date launch available buy download wait long soon until year month day work run mod mods spec specs system requirement requirements minimum online",
    ),
  },
  {
    id: "older-consoles",
    ask: /\b(ps4|ps3|xbox one|xbox 360|nintendo switch|switch 2|(last|old|older|previous) (gen|generation|consoles?))\b|\b(on|for|to) (the |my |a )?(switch|nintendo)$/,
    with: words("ps4 ps3 pro 360 last old older previous gen generation nintendo switch 2 come coming out release released date available cloud stream streaming run work buy"),
  },
  {
    id: "dlc",
    ask: /\b(dlcs?|expansions?|expansion packs?|add ?ons?)\b/,
    with: words("first next dlc dlcs expansion pack packs add addon addons ons story come coming out release released date plan planned plans content extra free paid chapter soon until long year month day"),
  },
  {
    id: "co-op",
    ask: re(`\\bco ?op\\b|\\bcooperative\\b|\\bsplit ?screen\\b|\\b(?:two|2|second) players?\\b|\\bplay(?: it| this| ${GAME})?(?: together)?(?: along)? with (?:a |my |your |some |another |other )*${FRIEND}\\b|\\bplay(?: it| this| ${GAME})? together\\b`),
    with: words(
      "co op coop cooperative split screen splitscreen two 2 second together friend buddy buddies mate girlfriend boyfriend wife husband partner brother sister kid son daughter person people someone couch local mode story campaign along",
    ),
  },
  {
    id: "frame-rate",
    ask: /\b(\d+ ?)?fps\b|\bframe ?rates?\b|\bframes (a|per) second\b|\bperformance mode\b|\b(30|60|120) frames\b/,
    with: words("fps 30 60 120 30fps 60fps 120fps frame framerate rate second per performance mode run running pro slim base support option lock locked cap capped hit target quality graphics smooth"),
  },
  {
    id: "download",
    ask: /\bhow (big|large|much|many)\b.*\b(download|file|install|installation|space|storage|gb|gbs|gigs?|gigabytes?|disk|ssd|hard drive)\b|\b(download|file|install|installation) size\b/,
    with: words("big large much many download file install installed installation size space storage gb gbs gig gigabyte disk ssd hard drive free up room require required"),
  },
  {
    id: "disc",
    ask: /\bdis[ck]s?\b|\bphysical (copy|copies|edition|version|release)\b|\bboxed\b|\bhard copy\b/,
    with: words("disc disk discs disks physical copy copies edition boxed box hard come coming out release released buy code inside case store"),
  },
  {
    id: "price",
    ask: re(`\\bhow (?:much|expensive)(?! of)\\b.*\\b${GAME}\\b|\\b(?:price|cost) (?:of|for) ${GAME}\\b|\\b${GAME} (?:price|cost)\\b|\\bwhat does ${GAME} cost\\b|\\b(?:ultimate|standard|deluxe|special|collectors?) edition\\b`),
    it: /^how (much|expensive) (is|does|was) (it|this)( cost)?$|^what does (it|this) cost$/,
    with: words("much expensive price cost edition ultimate standard deluxe special collector collectors buy pay dollar difference between include included bonus worth store"),
  },
  {
    id: "cheats",
    ask: /\bcheats?\b/,
    with: words("cheat cheats code codes use using enter activate unlock turn on input type put enable start available list work working button"),
  },
  {
    id: "first-person",
    ask: /\b(first|1st) person\b/,
    with: words("first 1st person mode view camera perspective switch turn change use enter enable drive driving have"),
  },
  {
    id: "replay",
    ask: /\b(re ?play(ing|able)?|redo|repeat)\b.*\b(missions?|story|heists?|jobs?|game|chapters?)\b|\bmission (replay|select)\b|\bnew game plus\b|\bng ?plus\b|^(is there|does it have|has it got|any) (a )?new game( mode)?$|\bplay (a |the |old |past )?(missions?|story|heists?)\b.*\b(again|twice|over)\b/,
    with: words("replay replaying replayable re redo repeat mission story heist job chapter plus ng again twice over old past previous finished completed select main option mode after"),
  },
  {
    id: "after-story",
    ask: /\b(keep|continue|carry on|still|go on|play on)\b.*\bafter\b|\bafter (?:(?:the|you|i|we|finishing|finish|beating|beat|completing|complete|main) )*(story|game|ending|credits|campaign|(last|final) mission)\b|\b(post ?game|end ?game|epilogue)\b/,
    with: words(
      "keep continue carry on explore exploring free roam roaming freeroam after story main campaign ending end credits finish finished finishing beat beating complete completed completing last final mission happen do post postgame endgame epilogue over side quest everything world open else left",
    ),
  },
  {
    id: "length",
    ask: re(
      `\\bhow (?:long|many hours)\\b.*\\b(?:game|gta|gta6|grand theft auto|story|campaign)\\b|\\bhow (?:long|many hours)\\b.*\\b(?:beat|finish|complete|playthrough|play through|get through|credits)\\b|\\b(?:game|story|campaign) length\\b|\\blength of (?:${GAME}|the story|the campaign)\\b|\\bhours of (?:gameplay|story|content)\\b|\\bplay ?time\\b`,
    ),
    it: /^how long is it$/,
    with: words(
      "long many hour hours beat finish complete story campaign main side mission quest content whole full entire mode playthrough through length playtime time average normal normally usually everything end ending credits person gameplay day week last lasts until roughly",
    ),
  },
  {
    id: "missions",
    ask: /\b(how many|number of|amount of)\b.*\bmissions?\b|\bmission count\b/,
    with: words("many number amount mission main story count full whole entire campaign chapter 1 2 3 4 5 first second third fourth fifth per"),
  },
  { id: "chapters", ask: /\b(how many|number of) (story |main )?(chapters?|acts|parts)\b/, with: words("many number chapter act acts part parts story main campaign long") },
  {
    id: "map-size",
    ask: re(
      `\\bhow (?:big|large|huge|wide|long)\\b.*\\b(?:map|world|leonida)\\b|\\b(?:map|world) size\\b|\\bsize of (?:the )?(?:\\w+ )?(?:map|world)\\b|\\b(?:map|world|gta|game)\\b.*\\b(?:bigger|larger|smaller|twice)\\b|\\bhow (?:big|large|huge) (?:is|was) ${GAME}$|\\bacross the (?:whole |entire )?(?:map|state)\\b`,
    ),
    with: words(
      "big large huge wide long size map world open area square mile kilometer kilometre km km2 sq bigger larger smaller twice times compare compared 5 v five 4 red dead redemption 2 rdr2 san andreas los santos whole entire full playable land real life cross drive driving walk walking fly flying run running across state",
    ),
  },
  {
    id: "buildings",
    ask: /\b(how many|number of)\b.*\bbuildings\b|\b(enter|in|into|inside) (every|all|any|most)( of)?( the)? (building|house|shop)s?\b|\benterable\b|\binteriors\b/,
    with: words("many number building enter enterable in into inside walk every all any most open interior house shop count"),
  },
  {
    id: "vehicles",
    ask: /\b(how many|number of)\b.*\b(cars|vehicles)\b/,
    with: words("many number car vehicle total different drive drivable driveable type kind model motorcycle bike boat plane"),
  },
  { id: "weapons", ask: /\b(how many|number of)\b.*\b(weapons|guns|firearms)\b/, with: words("many number weapon gun firearm different type kind melee") },
  {
    id: "switch",
    ask: /\b(switch|switching|swap|swapping|change|changing|alternate)\b.*\b(characters?|protagonists?|jason|lucia)\b|\b(play|be|control|use|choose|become) (as )?(only |just )?(both |either )?(characters?|protagonists?|jason|lucia)\b/,
    with: words("switch switching swap swapping change changing alternate control use choose become character protagonist jason lucia both either between back forth other button only anytime time whenever free roam unlock"),
  },
  {
    id: "cast",
    ask: /\bwho (plays|played|voices|voiced|acts as)\b|\bvoice actors?\b|\bvoices? of\b|\b(actors?|actress|actresses)\b|\bcast\b|\b(played|voiced) by\b/,
    not: /^where\b/,
    with: words("plays played voice voices voiced act acts actor actress actresses cast jason lucia duval caminos main character behind real name both lead"),
  },
  {
    id: "jason-and-lucia",
    ask: re(
      `^who (?:is|are) (?:the )?(?:main |playable |two )*(?:jason|lucia|characters?|protagonists?)\\b|^(?:tell me about|describe) (?:jason|lucia)\\b|\\bwhat is the (?:story|plot|premise|storyline)(?: of ${GAME})?(?: about)?$|\\bwhat is ${GAME} about$|\\b(?:main|playable) characters?\\b|\\bprotagonists?\\b|\\bhow many characters can\\b|\\bwho do (?:you|i|we) play(?: as)?\\b`,
    ),
    it: /^what is it about$/,
    with: words("jason lucia duval caminos main character protagonist playable many two story plot premise storyline describe name couple"),
  },
  {
    id: "setting",
    ask: re(
      `\\bwhere (?:is|does|was|do) (?:it|the story|${GAME}) (?:set|take place|happen|based)\\b|\\bwh(?:at|ich) (?:city|cities|state|country|place)\\b.*\\b(?:set|based|take place)\\b|\\bwh(?:at|ich) (?:city|state|country|place) is ${GAME} in\\b|^(?:what|where) is (?:the )?(?:state of )?leonida$|\\bis (?:it|${GAME}) (?:set|based) in\\b|\\bis ${GAME} in (?:leonida|vice city)\\b`,
    ),
    it: /^wh(at|ich) (city|state|country|place) is (it|this)( in)?$/,
    with: words("set take place happen based city state country story vice america us usa miami florida"),
  },
  {
    id: "year",
    ask: re(`\\bwh(?:at|ich) (?:year|decade|time period|era)\\b.*\\b(?:set|take place|happen|game|gta|gta6|story)\\b|\\bwhen (?:is|does) (?:it|the story|${GAME}) (?:set|take place|happen)\\b`),
    it: /^what year is (it|this)( in)?$/,
    with: words("year decade time period era set take place happen story supposed"),
  },
  {
    id: "gta-5-first",
    ask: /\b(need|have|should|must|supposed)\b.*\b(play|played|finish|finished|know)\b.*\b(gta ?(5|v|4|iv|3)|gta (five|four)|(other|older|old|previous|earlier|last) (games?|gtas?|ones?))\b/,
    with: words("need have should must supposed play played playing finish finished know 5 v 4 iv 3 five four other older old previous earlier last one ones gtas first before understand story"),
  },
  {
    id: "wanted",
    ask: /\b(max|maximum|highest|top|most)\b.*\b(wanted|stars?)\b|\bhow many (wanted |police )?(stars|levels)\b|\b(lose|losing|escape|clear|get rid of|shake(?: off)?)\b.*\b(six|6) stars?\b|\b(six|6) stars?\b.*\b(lose|escape)\b/,
    with: words("max maximum highest top most many number wanted police cop star level heat six lose losing escape clear get rid shake off have"),
  },
  {
    id: "fast-travel",
    ask: /\bfast ?travel(l?ing|l?ed)?\b|\bteleport\b/,
    with: words("fast travel traveling travelling fasttravel teleport map taxi cab use unlock around work"),
  },
  {
    id: "swim",
    ask: /^(?:can|could|do|does|is it possible)\b.*\b(swim|dive|snorkel|scuba dive|go (?:underwater|(?:scuba )?diving|swimming|snorkel(?:l?ing)?))\b|^is there (?:any )?(?:swimming|(?:scuba )?diving)$/,
    with: words("swim swimming dive diving scuba snorkel snorkeling snorkelling underwater water sea ocean go jason lucia they character"),
  },
  {
    id: "photo-mode",
    ask: /\bphoto ?modes?\b|\b(?:take|taking) (?:a |some )?(?:photos?|pictures?|pics?|selfies?|screenshots?)\b/,
    with: words("photo mode photomode take taking picture pic selfie screenshot use open phone work where find"),
  },
  {
    id: "age",
    ask: re(
      `\\bage rating\\b|\\b(?:esrb|pegi)\\b|\\bhow old (?:do|must|should) (?:i|you|they|kids)\\b|\\brated (?:m|18|mature|for)\\b|\\bwhat (?:is|was) (?:it|this|${GAME}) rated\\b|\\bfor (?:my |a |an )?(?:kids?|child|children|teens?|teenagers?|(?:\\d+|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen) (?:year|yr)s? olds?)\\b`,
    ),
    with: words("age rating rated esrb pegi old must need have be play mature m 17 18 10 11 12 13 14 15 16 ten eleven twelve thirteen fourteen fifteen sixteen teen teenager kid child year yr appropriate suitable safe ok okay son daughter"),
  },
  {
    id: "radio",
    ask: /\b(?:how many|number of)\b.*\b(?:radio stations?|stations? (?:are )?on the radio|radios?)\b|\bradio stations? (?:are there|list)\b|^(?:what|which|list(?: of)?(?: the| all)?) radio stations\b/,
    with: words("many number radio station list there"),
  },
  {
    id: "endings",
    ask: re(`\\bendings?\\b|\\bhow (?:does|do|did|will) (?:it|the story|the campaign|${GAME}) end\\b|\\bwhat happens (?:at|in) the end\\b|\\b(?:choices|decisions) (?:matter|count|change|affect)\\b`),
    with: words(
      "ending end many number different multiple alternate alternative secret best good bad true worst choose pick unlock story main campaign explain explained happen final affect change choice decision matter count depend spoil spoiler",
    ),
  },
  {
    id: "endings",
    ask: /\b(does|do|did|will|can|is|are) (jason|lucia|they|he|she|anyone|somebody|either|both)\b.*\b(die|dead|live|survive|killed)\b|\bwho dies\b/,
    with: words("jason lucia they he she anyone somebody either both die dies dead live survive killed end ending story of them"),
    say: "No spoilers from me. There are at least six endings, and your choices decide which one you get.",
  },
  {
    id: "awards",
    ask: /\bgame of the year\b|\bgoty\b|\bgame awards?\b|\bhow many awards\b|\b(win|won) (any |an )?awards?\b/,
    with: words("year goty award awards win won many number"),
  },
  {
    id: "awards",
    ask: re(`\\b(?:is|was) ${GAME} (?:any |really |actually |that )?(?:good|fun|great|worth)\\b|\\bis it (?:really |actually )?worth (?:buying|getting|playing) ${GAME}$|\\bhow good is ${GAME}\\b|\\bshould i (?:buy|get|play) ${GAME}$`),
    it: /^is (it|this) (any |really |actually )?(good|fun|worth it|worth buying|worth playing)$/,
    with: words("good fun great worth buy buying get getting playing money any"),
    say: "It won Game of the Year and seven more awards at The Game Awards 2026.",
  },
  {
    id: "release",
    ask: re(`\\bwho (?:made|makes|developed|develops|created|published) ${GAME}\\b`),
    with: words("made makes developed develops created published"),
    say: "Rockstar Games. It came out on November 19, 2026, on PS5 and Xbox Series X and S.",
  },
  {
    id: "release",
    ask: re(
      `\\bwhen (?:did|does|do|is|was|will) (?:it|this|${GAME})(?: game)?(?: be| get)? (?:come|coming|came|launch|launched|launching|release|released|releasing|out|drop|dropped|available)\\b|\\b(?:release|launch) (?:date|day)\\b|\\bis ${GAME} (?:out|released|available)\\b|\\bwh(?:at|ich) (?:consoles?|platforms?|systems?)\\b|\\bwh(?:at|ich) year did (?:it|${GAME}) (?:come out|release|launch)\\b|\\bis (?:it|${GAME})(?: coming| out| available| playable)* (?:on|for) (?:the |my )?(?:ps5|playstation|xbox|mobile|android|ios|iphone|ipad)\\b`,
    ),
    with: words("come coming came out launch launched launching release released releasing drop dropped available playable date day year platform system 5 mobile android ios iphone ipad exclusive"),
  },
];

/** The ids this module can hear, in no particular order. */
export const BASIC_IDS = [...new Set(TOPICS.map((t) => t.id))];

/** "Can you…", "is there…": a question that wants a yes or a no first. */
const YES_NO = /^(?:so |and |but |hey )?(?:is|are|was|were|does|do|did|will|would|can|could|has|have|should|isnt|arent|doesnt|dont|wont|cant)\b/;

export interface BasicTalk {
  /** The entry a question is after, or null. `t` is plain text, as plainText() leaves it; `open`: something on the map could be the "it". */
  find(t: string, open?: boolean): Basic | null;
  answer(t: string, ctx: GuideContext): Plan | null;
}

export function basicTalk(file: BasicsFile): BasicTalk {
  const byId = new Map(file.items.map((x) => [x.id, x]));

  function topicOf(t: string, open: boolean): Topic | undefined {
    const rest = contentWords(t).filter((w) => !ANY.has(w));
    return TOPICS.find((x) => (x.ask.test(t) || (!open && x.it?.test(t))) && !x.not?.test(t) && rest.every((w) => x.with.has(w)));
  }

  return {
    find: (t, open = false) => byId.get(topicOf(t, open)?.id ?? "") ?? null,
    answer(t, ctx) {
      const topic = topicOf(t, !!(ctx.pinId || ctx.namedI != null || ctx.placeOpen || ctx.trip));
      const x = topic && byId.get(topic.id);
      if (!x) return null;
      const said = topic.say ?? (YES_NO.test(t) ? x.a : x.a.replace(/^(?:Yes|No)\. /, ""));
      // The next few from the same part of the page.
      const group = file.items.filter((y) => y.group === x.group);
      const from = group.indexOf(x);
      return {
        act: { type: "link", href: `${BASICS_PAGE}#${x.id}`, label: "More quick answers" },
        reply: {
          text: `${said}${x.confidence === "confirmed" ? "" : " (Reported, not official.)"}`,
          speak: said,
          chips: [...group.slice(from + 1), ...group.slice(0, from)].slice(0, 3).map((y) => y.short),
        },
      };
    },
  };
}
