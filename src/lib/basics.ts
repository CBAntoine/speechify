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

/** The words as a question's own come out: "movies" loses its s in a way that "movie" never had it, so those are in here twice. */
const words = (s: string) => new Set(contentWords(s));

/** Names that turn up in the older games. Who does in this one is a surprise, apart from the few the entry gives away. */
const OLD_FRIENDS = "(?:niko|nico|tommy|vercetti|cj|carl johnson|claude|lamar|lester|roman|luis lopez|johnny klebitz|big smoke|ryder|lance vance|ken rosenberg)";

interface Topic {
  id: string;
  /** What the question has to say. */
  ask: RegExp;
  /** The same with only "it" for the game, so it counts when nothing else is open. */
  it?: RegExp;
  not?: RegExp;
  /** Said instead of the entry's own answer, when the question comes at it from another side. */
  say?: string;
  /** With `say`: open the entry's pins all the same. */
  show?: true;
  /** With `say`: what to offer next, instead of the entry's own. */
  next?: string[];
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
    id: "gta-plus",
    ask: /\bgta plus\b/,
    with: words("plus membership member subscription subscribe month monthly cost price much worth buy pay include included benefit do cancel free car garage online work"),
  },
  {
    id: "offline",
    ask: re(`\\b(?:need|needs|require|requires|have to have|must have)\\b.*\\b(?:internet|connection|connected|wifi|wi fi|online|ps ?plus|playstation plus|game ?pass|xbox live)\\b|\\b(?:play|playable|work|run)\\b.*\\bwithout (?:the |an? )?(?:internet|connection|wifi|wi fi|ps ?plus|playstation plus|game ?pass)\\b|\\balways online\\b`),
    not: /\b(this|the) (site|website|map|page|app|guide)\b|\bdoes this\b/,
    with: words("need require have must play playable work run without internet connection connected wifi wi fi online ps plus psplus playstation game pass gamepass xbox live story mode single always campaign constant"),
    say: "No. The whole story works offline once it's downloaded, and you don't need PS Plus or Game Pass to play it.",
  },
  {
    id: "offline",
    ask: re(`\\b(?:play|playable|playing)\\b.*\\boffline\\b|\\b${GAME}\\b.*\\boffline\\b|\\boffline (?:mode|play)\\b|^is it offline$`),
    not: /\b(site|website|map|page|app|guide)\b/,
    with: words("offline mode story campaign internet work without"),
  },
  {
    id: "game-pass",
    ask: re(`\\bgame ?pass\\b|\\bps ?plus\\b|\\bplaystation plus\\b|\\bdemo\\b|\\b(?:free|game) trial\\b|\\bfree (?:download|to play)\\b|\\bdownload ${GAME} (?:for )?free\\b|\\bis ${GAME} (?:a )?free(?: game)?$`),
    with: words("game pass gamepass plus psplus ps playstation demo trial free download play ultimate extra premium essential day one coming come available include included subscription there try before buy"),
  },
  {
    id: "online",
    ask: /\b(online|multi ?player|cross ?(play|platform))\b/,
    not: /\b(need|have|must|requires?|always|without)\b.*\bonline\b|^(are|r) (you|we)\b|\bam i\b/,
    with: words("online multiplayer multi cross crossplay platform mode come coming out release released date launch launching start starting begin free wait long soon until beta friend friends year month day work working"),
  },
  {
    id: "pc",
    ask: /^mods$|\bmodding\b|\b(?:use|install|add|get|have|has|are there|is there|support)\b.*\bmods?\b|\bmod (?:menus?|support)\b/,
    with: words("mod mods modding modded use install add get have support menu there pc console official download"),
    say: "Not officially. Mods need a PC version, and Rockstar hasn't announced one yet.",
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
    id: "keyboard",
    ask: /\bkeyboards?\b|\bmouse\b|\bkbm\b|\bmkb\b/,
    not: /^where\b/,
    with: words("keyboard mouse kbm mkb support supported controller use using control work compatible instead"),
  },
  {
    id: "price",
    ask: re(`\\bhow (?:much|expensive)(?! of)\\b.*\\b${GAME}\\b|\\b(?:price|cost) (?:of|for) ${GAME}\\b|\\b${GAME} (?:price|cost)\\b|\\bwhat does ${GAME} cost\\b|\\bhow (?:much|expensive)\\b.*\\b(?:ultimate|standard|deluxe|special|collectors?) edition\\b|\\b(?:price|cost)\\b.*\\bedition\\b|\\bedition\\b.*\\b(?:price|cost)\\b|\\bstandard edition$`),
    it: /^how (much|expensive) (is|does|was) (it|this)( cost)?$|^what does (it|this) cost$/,
    with: words("much expensive price cost edition ultimate standard deluxe special collector collectors buy pay dollar store"),
  },
  {
    id: "ultimate",
    ask: /\bupgrade\b.*\b(ultimate|edition)\b|\bultimate upgrade\b/,
    with: words("upgrade upgrading ultimate edition standard later after buy cost price much"),
    say: "It's $20. Xbox lets you upgrade from the store later. On PS5, reports differ. You get bonus cars, guns, clothes and a few extra shops, but no extra missions.",
  },
  {
    id: "ultimate",
    ask: /\b(ultimate|deluxe|special|collectors?) (edition|version)\b|^ultimate$|\bdifference between\b.*\beditions?\b|\bpre ?order (bonus(es)?|items?|content)\b/,
    with: words("ultimate edition version standard deluxe special collector collectors two difference between include included bonus worth buy contain come item content extra preorder pre order"),
  },
  {
    id: "cheats",
    ask: /\b(money|cash)\b.*\bcheats?\b|\bcheats?\b.*\b(money|cash)\b|\b(infinite|unlimited) money\b/,
    with: words("money cash cheat code infinite unlimited free there"),
    say: "Yes. One adds $250,000. It only works once you've finished the story, though, and you can't save or earn trophies while a cheat is on.",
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
    id: "day-length",
    ask: /\bhow (?:long|many (?:real )?(?:minutes|hours))\b.*\b(?:is|are|does|do|in|for) (?:an?|one|1|the|each|every|1 full|a full) (?:in ?game |gta ?6? |full |single |whole )*(?:day|night|hour|24 hours)\b|\bday length\b|\blength of a day\b/,
    with: words("long length many minute hour day night real life time ingame full single whole last take cycle 24 one 1 each 5 v gta5 compared"),
  },
  {
    id: "day-length",
    ask: /\bday (?:and |n )?night cycle\b|\bday and night\b|\bdoes it (?:get dark|turn night|become night)\b/,
    with: words("day night cycle dark there become turn time"),
    say: "Yes. A full day takes about 2 hours and 24 minutes, three times as long as in GTA 5. Sleep at a safehouse to skip ahead.",
  },
  {
    id: "day-length",
    ask: /\b(?:skip|pass|advance|change|speed up|fast forward)\b.*\b(?:time|night|day|hours?)\b|\bmake it (?:night|day|dark|morning)\b|\bwait (?:until|till|for) (?:it is )?(?:night|morning|dark|day)\b/,
    not: /\b(tour|route|hunt|today|tomorrow)\b/,
    with: words("skip skipping pass advance change speed up fast forward make wait until till time night day hour dark morning clock"),
    say: "Sleep at a safehouse. You can wake up in the morning, at noon, in the evening or at midnight.",
  },
  {
    id: "budget",
    ask: /\bhow many people (?:\w+ )?(?:work|worked|made|make|developed)\b|\bhow (?:long|many years)\b.*\b(?:to make|to develop|in development|in the making)\b/,
    with: words("many people work worked made make making developed develop development long year take took"),
    say: "Rockstar hasn't given numbers. Reports put it at about ten years and thousands of people.",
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
    ask: /\b(how many|number of|amount of)\b.*\bmissions?\b|\bmission count\b|\bhow (?:long|big) is (?:the )?(?:chapter (?:[1-5]|one|two|three|four|five)|(?:first|second|third|fourth|fifth|last|final) chapter)\b/,
    with: words("many number amount mission main story count full whole entire campaign chapter 1 2 3 4 5 two three four five first second third fourth fifth last final per long big"),
  },
  {
    id: "beginner",
    ask: /\b(?:i am|im|we are) (?:(?:totally|completely|brand|pretty|kinda|very) )?new\b|\b(?:tips?|advice|help|hints?|guide|tricks?)\b.*\b(?:beginners?|newbies?|noobs?|starters?|new players?|first timers?|starting out|getting started|just started|just starting|early game|the start|the beginning|before (?:i |you )?(?:start|play|playing|starting))\b|\b(?:beginners?|newbies?|noobs?|new players?|starters?|starting|early game|getting started|first timers?)\b.*\b(?:tips?|advice|help|hints?|guide|tricks?)\b|\bjust (?:got|bought|started|starting|installed|downloaded|begun)(?: playing)?(?: (?:the game|gta6|playing|today|yesterday|out))+$|\bwhat (?:should|do) i (?:need to )?know (?:before|first|as a|when)\b|\bnever played\b|^(?:i |we )?(?:have )?just started$/,
    not: /\b(?:pistol|car|secret|find|pin|news)\b/,
    with: words("new game gta6 tip advice help hint guide trick beginner newbie noob starter player first timer starting out getting started just early start beginning before play playing got bought installed downloaded begun today yesterday what should know never played good best useful general any today some give totally completely brand pretty kinda very"),
  },
  {
    id: "which-chapter",
    ask: /\b(?:what|which) chapter (?:am i|are we|is (?:this|it|mine)|i am|we are|do i|did i)\b|\b(?:see|check|tell|know|find out|look up|show)\b.*\b(?:what|which|my|current)\b.*\bchapter\b|\b(?:my|current) chapter\b/,
    with: words("what which chapter see check tell know find out look up show current progress where how can menu pause screen far story recap get number youre"),
  },
  {
    id: "chapters",
    ask: /\b(how many|number of) (story |main )?(chapters?|acts|parts)\b|\b(?:longest|shortest|biggest) chapter\b/,
    with: words("many number chapter act acts part parts story main campaign long longest shortest biggest"),
  },
  {
    id: "map-size",
    ask: re(
      `\\bhow (?:big|large|huge|wide|long)\\b.*\\b(?:map|world|leonida)\\b|\\b(?:map|world) size\\b|\\bsize of (?:the )?(?:\\w+ )?(?:map|world)\\b|\\b(?:map|world|gta|game)\\b.*\\b(?:bigger|larger|smaller|twice)\\b|\\bhow (?:big|large|huge) (?:is|was) ${GAME}$|\\bacross the (?:whole |entire )?(?:map|state)\\b`,
    ),
    with: words(
      "big large huge wide long size map world open area square mile kilometer kilometre km km2 sq bigger larger smaller twice times compare compared 5 v five 4 gta5 gta4 red dead redemption 2 rdr2 san andreas los santos whole entire full playable land real life cross drive driving walk walking fly flying run running across state",
    ),
  },
  {
    id: "buildings",
    ask: /\b(how many|number of)\b.*\bbuildings\b|\b(enter|in|into|inside) (every|all|any|most)( of)?( the)? (building|house|shop)s?\b|\benterable\b|\binteriors\b/,
    with: words("many number building enter enterable in into inside walk every all any most open interior house shop count"),
  },
  {
    id: "carry",
    ask: /\bhow many (?:guns|weapons|rifles|pistols)\b.*\b(?:carry|hold|take|wear|can (?:i|you) have)\b|\b(?:carry|hold)\b.*\b(?:guns|weapons|rifles)\b|\bwhere\b.*\b(?:store|stash|keep|put|leave)\b.*\b(?:guns|weapons)\b|\bweapon (?:slots?|limit|wheel)\b|\b(?:gun|weapon) lockers?\b/,
    with: words("many gun weapon rifle pistol carry hold have take wear more all store stash keep put leave slot limit wheel locker trunk time once same two extra spare"),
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
    id: "songs",
    ask: /\bhow many\b.*\b(?:songs?|tracks|music)\b|\bwhat (?:songs|music)\b|\b(?:track ?list|song ?list|soundtrack|licensed (?:music|songs))\b/,
    not: /\btrailers?\b/,
    with: words("many song track music what tracklist list soundtrack licensed radio station there full official album artist"),
  },
  {
    id: "setting",
    ask: /^(?:is|are|can|could|do|does|will|how)\b.*\b(?:los santos|san andreas|liberty city|san fierro|las venturas)\b|^los santos$/,
    not: /\bhouse\b|^(?:where|show|take)\b/,
    with: words("los santos san andreas liberty city fierro las venturas go visit travel map include included there fly back"),
    say: "No. The whole game takes place in Leonida, its version of Florida.",
  },
  {
    id: "setting",
    ask: /\bis (?:vice city|leonida) (?:really |just |actually |supposed to be |meant to be |based on |based in |in |a |an )*(?:miami|florida|vice city|leonida|real)\b|\bwhat (?:is|are) (?:leonida|vice city) (?:based on|supposed to be|in real life|meant to be)\b|\bwhat (?:real )?(?:state|city|country|place) is (?:leonida|vice city)(?: in| based on)?$/,
    with: words("vice city miami florida real based supposed meant state country place life just really actually"),
    say: "Leonida is the game's version of Florida. Vice City is its Miami, and the Leonida Keys are the Florida Keys.",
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
    with: words("need have should must supposed play played playing finish finished know 5 v 4 iv 3 five four gta5 gta4 gta3 other older old previous earlier last one ones gtas first before understand story"),
  },
  {
    id: "surrender",
    ask: /\bsurrender(?:ing)?\b|\b(?:put|hold|raise|get)\b.*\bhands up\b|\bturn (?:my|your)selfs? in\b|\bgive (?:my|your)?self up\b/,
    with: words("surrender surrendering police cop put hold raise hand up turn myself yourself self in give cop arrest arrested button"),
  },
  {
    id: "respray",
    ask: /\b(?:police|cops?)\b.*\b(?:recogni[sz]e|know|remember|identify|look for)\b/,
    with: words("police cop recognize recognise know remember identify look for car vehicle face clothes outfit jason lucia description"),
    say: "Yes. They look for the car they saw you in, and for your face and clothes. Another car or a respray takes care of the first part.",
    show: true,
  },
  {
    id: "respray",
    ask: /\b(?:re ?spray(?:s|ing)?|repaint(?:ing)?|paint(?:ing)?|pay n spray)\b.*\b(?:lose|loses|cops?|police|wanted|stars?|heat|escape)\b|\b(?:lose|cops?|police|wanted|stars?|heat|escape)\b.*\b(?:re ?spray(?:s|ing)?|repaint(?:ing)?|paint(?:ing)?|pay n spray)\b/,
    with: words("respray resprays respraying spray repaint repainting paint painting color colour change lose cop police wanted star level heat escape pay n car vehicle work help make does remove clear rid"),
  },
  {
    id: "wanted",
    ask: /\bhow do(?:es)? (?:the )?(?:wanted|police) (?:system|levels?|stars?) work\b|^wanted (?:levels?|stars?|system)$|\b(max|maximum|highest|top|most)\b.*\b(wanted|stars?)\b|\bhow many (wanted |police )?(stars|levels)\b|\b(lose|losing|escape|clear|get rid of|shake(?: off)?)\b.*\b(six|6) stars?\b|\b(six|6) stars?\b.*\b(lose|escape)\b/,
    with: words("max maximum highest top most many number wanted police cop star level heat six lose losing escape clear get rid shake off have system work"),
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
    id: "ages",
    ask: /\bhow old (?:is|are) (?:jason|lucia|they|both|(?:the )?(?:main )?characters)\b|\b(?:jason|lucia)s? (?:age|birthday|birth ?date)\b|\b(?:age|birthday) of (?:jason|lucia)\b|\bwhen (?:is|was) (?:jason|lucia)s? (?:birthday|born)\b/,
    with: words("old age birthday birth date birthdate born jason lucia both they main character when"),
  },
  {
    id: "change-station",
    ask: /\b(?:change|switch|pick|choose|select)\b.*\b(?:radio|stations?)\b|\bturn (?:on|off|up|down)\b.*\bradio\b|\b(?:turn|switch) the radio (?:on|off)\b/,
    with: words("change changing switch switching pick choose select radio station turn on off car music button"),
  },
  {
    id: "radio",
    ask: /\b(?:how many|number of)\b.*\b(?:radio stations?|stations? (?:are )?on the radio|radios?)\b|\bradio stations? (?:are there|list)\b|^(?:what|which|list(?: of)?(?: the| all)?)(?: are)?(?: the)? radio stations\b/,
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
    // "Where does Jason live" wants the house.
    not: /^where\b/,
    with: words("jason lucia they he she anyone somebody either both die dies dead live survive killed end ending story of them"),
    say: "No spoilers from me. There are at least six endings, and your choices decide which one you get.",
  },
  {
    id: "endings",
    ask: /\bwhat happens (?:when|if) (?:jason|lucia|they|one of them) (?:dies|die)\b/,
    with: words("jason lucia they one dies die happen when if story end"),
    say: "No spoilers from me. There are at least six endings, and your choices decide which one you get.",
  },
  {
    id: "endings",
    ask: /\b(?:villains?|bad guys?|antagonists?|traitors?|snitch|the rat|betrays?|betrayed)\b/,
    not: /\b(outfit|clothes|costume)\b/,
    with: words("villain bad guy antagonist traitor snitch rat betray betrayed main final jason lucia brian boss story who"),
    say: "That's for the story to tell. I don't give away twists or endings.",
  },
  {
    id: "post-credits",
    ask: /\bpost ?credits?\b|\b(?:scenes?|cut ?scenes?|anything)\b.*\b(?:after|in|during) (?:the )?(?:end )?credits\b|\bend credits? scenes?\b|\b(?:skip|watch|sit through) the (?:end )?credits\b/,
    with: words("post credit postcredit scene cutscene cut end after during secret skip watch sit through there hidden"),
  },
  {
    id: "returning",
    ask: re(`^(?:is|are|does|do|will|can|did|was)\\b.*\\b(?:trevor|michael|franklin)\\b|^(?:trevor|michael|franklin)(?: philips| de santa| clinton)?$`),
    with: words("trevor michael franklin philips santa clinton de appear return returning back cameo show up there still alive dead 5 v gta5 mention mentioned in"),
    say: "Only in passing. Trevor, Michael and Franklin get a mention, but they don't show up. Michael's son Jimmy does.",
  },
  {
    id: "returning",
    ask: re(`^(?:is|are|does|do|will|can|did|was)\\b.*\\b${OLD_FRIENDS}\\b`),
    with: words("niko nico tommy vercetti cj carl johnson claude lamar lester roman bellic luis lopez johnny klebitz big smoke ryder lance vance ken rosenberg appear return returning back cameo show up there still alive dead mention mentioned in"),
    say: "I'd rather not spoil who turns up. Michael's son Jimmy does, and so does Kent Paul from Vice City. The rest is for you to find.",
  },
  {
    id: "returning",
    ask: /\b(?:jimmy|kent paul)\b.*\b(?:gta6|game|appear|return|back|cameo|there)\b|\b(?:gta ?(?:5|v|4|iv)|old|older|previous|returning|past|other)\b.*\bcharacters?\b|\bcharacters? from\b|\bcameos?\b/,
    with: words("jimmy kent paul de santa gta 5 v 4 iv gta5 gta4 gta3 old older previous returning past other character from cameo there appear return back show up in san andreas vice city any"),
  },
  {
    id: "prison",
    ask: /\b(?:why|how|what)\b.*\blucia\b.*\b(?:prison|jail|arrested|locked up|behind bars)\b|\bwhat did lucia do\b/,
    with: words("lucia prison jail arrested locked up behind bar go get in end do why"),
  },
  {
    id: "sales",
    ask: re(`\\bhow many (?:copies|units|sales)\\b|\\bhow many people (?:bought|own|play|are playing|have)\\b|\\b(?:copies|units) (?:sold|has|have|did)\\b|\\bsales (?:numbers?|figures?|record)\\b|\\b${GAME} sales\\b|\\bhow (?:well|much|many) (?:did|has|have|is) ${GAME} (?:sell|sold|selling|make|made|earned?)\\b|\\bhow much money (?:did|has|have) (?:it|rockstar|take ?two|${GAME}) (?:make|made|earned?)\\b`),
    with: words("many copy unit sale sell sold selling people bought own have playing number figure record money much well make made earn earned take two so far million billion day first"),
  },
  {
    id: "budget",
    ask: re(`\\bbudget\\b|\\bcosts?\\b.*\\bto (?:make|develop|create|produce)\\b|\\bhow much did (?:rockstar|take ?two|they) (?:spend|pay)\\b`),
    with: words("budget cost much make making develop development create produce spend pay take two they million billion most"),
  },
  {
    id: "engine",
    ask: /\bray ?trac(?:ing|ed)\b|\bpath ?trac(?:ing|ed)\b/,
    with: words("ray trace traced tracing raytracing raytraced path pathtracing support have use pro lighting reflection global illumination"),
    say: "Yes, for the lighting, Digital Foundry found. The game runs on RAGE, Rockstar's own engine.",
  },
  {
    id: "engine",
    ask: /\bwh(?:at|ich) (?:game )?engine\b|\brage engine\b|\bunreal(?: engine)?\b|\bengine (?:does|is|did)\b/,
    not: /\b(car|sound|swap|running)\b/,
    with: words("engine rage unreal 5 use used run built made power new does"),
  },
  {
    id: "trailer-songs",
    ask: /\btrailers?\b.*\b(?:songs?|music|track|soundtrack)\b|\b(?:songs?|music|track|soundtrack)\b.*\btrailers?\b/,
    with: words("trailer song music track soundtrack first second third 1 2 3 one two three launch new play name called title final"),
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
  // ── Playing it ──
  {
    id: "save",
    ask: /\b(?:auto ?)?sav(?:e|es|ing)\b/,
    not: /\b(?:progress|ticks?|pins?|route|place|spot|site|website|app|money|page|list)\b/,
    with: words("save saves saving autosave auto manual manually file slot game anywhere anytime time often many mission during while how menu button free roam quick quicksave load bed safehouse"),
  },
  {
    id: "difficulty",
    ask: re(`\\bdifficult(?:y|ies)\\b|\\b(?:easy|easier|hard|harder|story) mode\\b|\\bmake (?:it|the game|combat|driving|${GAME}) easier\\b|\\bhow (?:hard|difficult) is ${GAME}\\b|\\baccessib(?:le|ility)\\b`),
    not: /\bmission\b/,
    with: words("difficulty difficult level setting settings option change choose select lower raise turn easy easier hard harder mode make there accessible accessibility combat driving menu"),
  },
  {
    id: "skip",
    ask: /\bskip(?:ping)?\b.*\bmissions?\b|\bmissions? skip\b/,
    with: words("skip skipping mission story main side whole hard part there option"),
    say: "Not a whole mission. After a few fails, though, the game offers to jump to the next checkpoint.",
  },
  {
    id: "skip",
    ask: /\b(?:restart|retry|start over|try again|reset|quit|cancel|abandon)\b.*\bmissions?\b/,
    with: words("restart retry start over try again reset quit cancel abandon mission checkpoint last failed fail"),
    say: "Pause for the mission's own options, or retry from the last checkpoint when it goes wrong. After a few fails you can also jump to the next checkpoint.",
  },
  {
    id: "skip",
    ask: /\bskip(?:ping|pable)?\b.*\b(?:cut ?scenes?|scenes?|dialogues?|conversations?|intros?|prologue)\b|\b(?:cut ?scenes?|dialogues?)\b.*\bskip(?:ped|pable)?\b/,
    with: words("skip skipping skipped skippable cutscene cut scene dialogue conversation intro story mission how button there option"),
  },
  {
    id: "map-open",
    ask: re(
      `^(?:is|are|can|do|does|when|what|how)\\b.*\\b(?:map|world|areas?|regions?|state|leonida|counties|county)\\b.*\\b(?:open(?: up)?|unlock(?:ed|s)?|locked|accessible|explorable)\\b|^(?:how|when)\\b.*\\b(?:unlock|reveal|uncover|open up)\\b.*\\b(?:map|areas?|regions?|counties|county|vice city|fog)\\b|\\bfog\\b.*\\b(?:map|clear|of war)\\b|\\bclear\\b.*\\bfog\\b|\\b(?:can|when|do)\\b.*\\b(?:leave|get out of) (?:vice city|key lento|the keys|port gellhorn|the first (?:area|island))\\b|\\bwhen (?:do|can) (?:i|you|we) (?:get to|go to|visit|reach) vice city\\b|\\bopen world\\b`,
    ),
    with: words("whole entire full map world open unlock unlocked locked reveal uncover clear fog war area region county state vice city new more other start beginning begin free roam explore explorable accessible end leave get out key lento keys port gellhorn first island up rest story chapter right away immediately reach visit go"),
  },
  {
    id: "hud",
    ask: /\bhud\b|\bmini ?map\b/,
    not: /^where\b/,
    with: words("hud minimap mini map radar compass turn off on hide remove disable enable get rid without change size bigger smaller setting settings dynamic ui street name option screen clean no"),
  },
  {
    id: "crouch",
    ask: /\b(?:go|going|lie|lay|get) (?:prone|down flat|flat)\b|\bprone\b/,
    with: words("prone lie lay down flat go going"),
    say: "No. You can crouch with Circle, or B on Xbox, but you can't lie flat on the ground.",
  },
  {
    id: "crouch",
    ask: /\bcrouch(?:ing)?\b|\bhow do (?:i|you) (?:duck|sneak)\b/,
    with: words("crouch crouching duck sneak button press mode stand"),
  },
  {
    id: "relationship",
    ask: /\b(?:raise|increase|improve|max|build|boost|fix|repair|get|restore|keep|better)\b.*\b(?:relationship|trust|bond)\b|\b(?:relationship|trust|bond)\b.*\b(?:up|higher|max|low|lower|drop(?:s|ping)?|going down|decrease|better|fast)\b/,
    with: words("raise increase improve max maximum build boost fix repair get restore keep better relationship trust bond meter level up higher low lower drop dropping going down decrease fast quick quickly good jason lucia between couple"),
    say: "Go on dates, eat and work out together, answer each other's texts and do jobs as a pair. Leaving each other alone for long lowers it.",
  },
  {
    id: "relationship",
    ask: /\brelationship\b|\btrust (?:meter|level|bar|system)\b/,
    with: words("relationship trust meter level bar system status how does work do mean affect matter jason lucia between highest max maximum many"),
  },
  {
    id: "phone",
    ask: /\bsocial (?:media|network)\b|\b(?:post|upload|share|follow)\b.*\bsnapmatic\b|\bsnapmatic\b.*\b(?:post|upload|share|follow)\b/,
    with: words("social media network snapmatic post upload share follow people picture photo use called name app call instagram tiktok own follower"),
    say: "The game has its own social feed, Snapmatic, on your phone. You can scroll through it, but guides say you can't post anything yourself.",
  },
  {
    id: "phone",
    ask: /\b(?:use|open|get out|take out|pull out|bring up|check|access)\b.*\b(?:cell ?)?phone\b|\bphone apps?\b|\bapps\b.*\bphone\b|\bwhat can (?:i|you) do on (?:the|your|my) phone\b|\bwhat apps\b/,
    not: /\b(?:photo|picture|selfie|site|map|website)\b/,
    with: words("use open get out take pull bring up check access phone cellphone cell app what button do many list there"),
  },

  {
    id: "store-hours",
    ask: /\b(?:shops?|stores?|everything|places?|bars?|clubs?|gun stores?)\b.*\b(?:close|closed|closing|open|opening)\b.*\b(?:night|hours?|24|late|always|early|time|sunday)\b|\b(?:do|does|are)\b.*\b(?:shops?|stores?)\b.*\b(?:close|closed|open)\b|\b(?:opening|store|shop) hours\b/,
    not: /\bhow (?:do|can)\b|\b(?:near|nearest|closest)\b/,
    with: words("shop store everything place bar club gun clothes close closed closing open opening night hour 24 7 late always early time when day there"),
  },

  // ── Staying alive ──
  {
    id: "heal",
    ask: /\b(?:body )?armou?r\b|\bbullet ?proof vests?\b|\bvests?\b/,
    not: /\b(?:car|truck|vehicle|van)\b/,
    with: words("body armor armour bullet proof bulletproof vest buy wear use put restore repair refill best heavy where how there cost much"),
    say: "Buy body armor at a gun store. It has its own bar, it doesn't refill by itself, and it takes the same slot as a parachute.",
    next: ["Nearest gun store"],
  },
  {
    id: "heal",
    ask: /\bheal(?:s|ing|ed)?\b|\b(?:get|gain|restore|regain|refill|recover|regenerate|raise|increase)\b.*\bhealth\b|\bhealth\b.*\b(?:back|regen\w*|recover|refill|restore|low|items?)\b|\bzombix\b|\bmed ?kits?\b|\bfirst aid\b/,
    not: /\b(?:max|maximum|permanent(?:ly)?)\b/,
    with: words("heal healing healed health get gain restore regain refill recover regenerate regen regeneration back low fast fastest quick quickly use zombix medkit med kit first aid item food eat self myself yourself more button up full buy fight combat"),
  },
  {
    id: "die",
    ask: /\bwhat happens\b.*\b(?:die|dies|died|killed|arrested|busted|caught|wasted)\b|\b(?:lose|losing|keep|drop|dropped)\b.*\b(?:die|dying|died|killed|arrested|busted|death|wasted)\b|\b(?:die|dying|death|arrested|busted|wasted)\b.*\b(?:lose|penalty|punishment)\b|\bhospital (?:fee|bill)\b|\bget(?:ting)? (?:arrested|busted)\b/,
    with: words("happen when if after you die dying died dead death killed get getting arrested busted caught wasted lose losing keep drop dropped money cash gun weapon item stuff penalty punishment jail police cop hospital fee bill much everything"),
  },
  {
    id: "eat-sleep",
    ask: /^(?:can|do) (?:you|i|they|jason|lucia)(?: and lucia)? (?:actually )?(?:eat|sleep)$|\bcan you eat\b/,
    with: words("eat sleep food jason lucia actually restaurant burger"),
    say: "Yes. A meal gives you a short boost, and food with a heart icon heals you as well. Sleep at a safehouse to pass the time.",
  },
  {
    id: "eat-sleep",
    ask: /\b(?:need|have|must|should|required)\b.*\b(?:eat|sleep|food|rest)\b|\b(?:food|eating|sleeping|sleep|hunger)\b.*\b(?:matter|important|do|does|necessary|affect)\b|\bdoes (?:food|eating|sleeping|sleep|hunger)\b|\b(?:hunger|hungry|tired)\b/,
    with: words("need have must should required eat eating sleep sleeping food rest matter important necessary affect hunger hungry tired jason lucia day every often how what does do meter system happen if when dont"),
  },
  {
    id: "animals",
    ask: /\bsharks?\b.*\b(?:attack|kill|eat|bite|dangerous|hurt|there)\b|^(?:is|are) there (?:any )?sharks?\b|\b(?:attacked|killed|eaten) by (?:a )?sharks?\b/,
    with: words("shark attack kill eat bite dangerous hurt water sea ocean swim attacked killed eaten get"),
    say: "They're out there, but they mostly leave you alone. Alligators and panthers are the ones to watch. Both can kill you.",
  },
  {
    id: "animals",
    ask: /\b(?:alligators?|gators?|crocodiles?|crocs?|panthers?|cougars?|snakes?|rattlesnakes?|animals?|wildlife)\b.*\b(?:attacks?|kill|eat|bite|dangerous|hostile|aggressive|hurt|deadly)\b|\b(?:attacks?|dangerous|deadly|deadliest|hostile|aggressive|killed by|attacked by|eaten by)\b.*\b(?:alligators?|gators?|crocodiles?|panthers?|snakes?|animals?|wildlife)\b|^(?:is|are) there (?:any )?(?:alligators?|gators?|crocodiles?|panthers?|snakes?|dangerous animals|wild animals)$/,
    with: words("alligator gator crocodile croc panther cougar snake rattlesnake animal wildlife wild attack kill eat bite dangerous hostile aggressive hurt deadly deadliest most killed attacked eaten get player there jason lucia"),
    say: "Yes. Alligators and panthers can kill you, and rattlesnakes bite. Sharks mostly leave you alone.",
  },

  // ── Getting around ──
  {
    id: "steal-cars",
    ask: /\b(?:steal|hot ?wire|break into|car ?jack|unlock|open|get into|start)\b.*\b(?:locked |parked |keyless )?(?:cars?|vehicles?)\b|\bslim ?jims?\b|\bkey ?cloners?\b/,
    not: /^where\b/,
    with: words("steal stealing hotwire hotwiring hot wire break into jack carjack carjacking unlock open get start locked parked keyless car vehicle slim jim slimjim key cloner keycloner without alarm how what does do quietly"),
  },
  {
    id: "buy-cars",
    ask: /\bbuy(?:ing)? (?:a |an |any |new |some |your |my )*(?:cars?|vehicles?|motorcycles?|motorbikes?)\b|^(?:is|are|can|do|does)\b.*\bcar dealer(?:s|ships?)?\b/,
    with: words("buy buying new car vehicle motorcycle motorbike dealer dealership there where how website online"),
  },
  {
    id: "keep-cars",
    ask: /\b(?:keep|register|registering|claim|own|save)\b.*\b(?:cars?|vehicles?|motorcycles?|motorbikes?|rides?)\b|\bmake\b.*\b(?:car|vehicle)\b.*\bmine\b|\b(?:cars?|vehicles?)\b.*\b(?:disappear(?:s|ing|ed)?|despawn(?:s|ing|ed)?|registered|registration)\b/,
    with: words("keep register registering registered registration claim own save car vehicle motorcycle motorbike ride stolen steal stole permanently forever find found make mine disappear disappearing disappeared despawn cost much fee why how lose"),
  },
  {
    id: "car-mods",
    ask: /\b(?:license|licence|number) plates?\b/,
    with: words("license licence number plate change custom customize new car fake swap get buy police cop how"),
    say: "Yes. Mod shops can change the plates, along with paint, liveries, wheels and engine parts.",
    show: true,
  },
  {
    id: "car-mods",
    ask: /\b(?:customi[sz]e|customi[sz]ing|modify|upgrade|tune|mod|pimp)\b (?:a |an |any |my |your |the |our )*(?:cars?|vehicles?|rides?|motorcycles?)\b|\b(?:car|vehicle) (?:customi[sz]ation|mods|upgrades|tuning)\b|\bhow (?:do|can) (?:i|you|we) (?:paint|tune) (?:a |my |your )?(?:cars?|vehicles?)\b/,
    with: words("customize customise customizing customization customisation modify upgrade tune tuning mod pimp paint car vehicle ride motorcycle how where own"),
  },
  {
    id: "trunk",
    ask: /\bdrop\b.*\b(?:guns?|weapons?)\b|\b(?:put away|holster)\b.*\b(?:guns?|weapons?)\b/,
    not: /\b(?:die|dead|arrested)\b/,
    with: words("drop put away holster gun weapon how button"),
    say: "Hold L1, or LB on Xbox, for the weapon wheel. Pick the gun and press Circle or B to drop it. Pick the fist to put your gun away.",
  },
  {
    id: "trunk",
    ask: /\b(?:use|open|access|get into|put|store|stow|keep)\b.*\btrunks?\b|\btrunk storage\b/,
    not: /\b(?:hide|body|bodies|someone)\b/,
    with: words("use open access get into put store stow keep trunk storage car gun weapon item loot bag thing how button in my"),
  },
  {
    id: "boats-planes",
    ask: /\b(?:buy|buying|own|keep|register|purchase)\b.*\b(?:boats?|planes?|aircraft|helicopters?|choppers?|jets?|yachts?|jetskis?|airplanes?|aeroplanes?)\b/,
    with: words("buy buying own keep register purchase boat plane aircraft helicopter chopper jet yacht jetski airplane aeroplane private speedboat where how"),
  },
  {
    id: "fuel",
    ask: /\brefuel(?:ing|ling)?\b|^(?:do|does|can|will|how|is|are|what)\b.*\bfuel\b|^(?:do|does|can|will|how)\b.*\b(?:need|use|run out of|get|put|buy|fill)\b.*\b(?:gas|petrol|gasoline)\b|\bfill up\b|\b(?:run|runs|running) out of (?:gas|petrol)\b|\bcharge\b.*\b(?:electric|car|vehicle)\b/,
    not: /^(?:where|nearest|closest|find|show)\b|\b(?:nearest|closest|station)\b/,
    with: words("fuel refuel refueling refuelling gas petrol gasoline car vehicle run runs running out need use fill up charge charging charger electric tank pump much cost put get buy how gauge meter motorcycle boat plane there system in"),
  },
  {
    id: "fastest-car",
    ask: /\b(?:fastest|quickest|best)\b.*\b(?:cars?|super ?cars?)\b/,
    not: /\b(?:mods?|shops?|build|chase|race|sell|steal|store|radio)\b/,
    with: words("fastest quickest best car supercar super overall single there where what which find get speed top number one"),
  },
  {
    id: "fastest-bike",
    ask: /\b(?:fastest|quickest|best)\b.*\b(?:motor ?bikes?|motor ?cycles?|bikes?)\b/,
    with: words("fastest quickest best motorbike motorcycle motor bike cycle overall there where what which find get speed top"),
  },
  {
    id: "fastest-boat",
    ask: /\b(?:fastest|quickest|best)\b.*\b(?:speed ?)?boats?\b|\b(?:speed ?)?boats?\b.*\b(?:fastest|quickest)\b/,
    with: words("fastest quickest best boat speedboat speed water where what"),
  },
  {
    id: "fastest-plane",
    ask: /\b(?:fastest|quickest|best)\b.*\b(?:planes?|aircraft|jets?|airplanes?|aeroplanes?)\b|\b(?:planes?|aircraft|jets?)\b.*\b(?:fastest|quickest)\b|\bfighter (?:jets?|planes?)\b|\blazer\b|\bfly (?:a |the )?jet\b/,
    with: words("fastest quickest best plane aircraft jet airplane aeroplane fighter lazer p 996 fly flying where get find steal there what how"),
  },

  // ── Money and guns ──
  {
    id: "money",
    ask: /\b(?:make|making|earn|earning|get|getting|farm|farming|grind)\b.*\b(?:money|cash|rich)\b|\b(?:best|fastest|quickest|easiest|good|easy|quick)\b.*\b(?:money|cash)\b|\bmoney (?:making|guide|method)\b/,
    not: /\b(?:back|glitch|exploit|launder|dirty|out of|from)\b/,
    with: words("make making earn earning get getting farm farming grind money cash rich fast faster quick quickly best fastest quickest easiest easy good way method early start beginning chapter 1 2 3 4 5 most lot million guide lots"),
  },
  {
    id: "property",
    ask: /\b(?:buy|buying|purchase|own|owning|rent)\b (?:a |an |any |my |your |another |the |new |own |more )*(?:houses?|homes?|propert(?:y|ies)|safe ?houses?|apartments?|mansions?|business(?:es)?|nightclubs?|shops|stores|real estate|land|condos?|penthouses?|buildings?)\b|^real estate$|\bare there (?:any )?business(?:es)?\b/,
    not: /\bgarages?\b/,
    with: words("buy buying purchase own owning rent house home property safehouse safe apartment mansion business nightclub shop store real estate land condo penthouse building new another more run there how where"),
  },
  {
    id: "mug",
    ask: /\bhostages?\b|\bzip ?ties?\b|\bkidnap(?:ping)?\b/,
    with: words("take taking hostage zip tie ziptie use kidnap kidnapping people person npc someone during robbery how there"),
    say: "No. Zip ties and hostages were a rumor before release, and players haven't found either in the game. You can only aim at people and rob them.",
  },
  {
    id: "mug",
    ask: /\b(?:rob|robbing|mug|mugging|hold up|stick up)\b.*\b(?:people|someone|somebody|npcs?|pedestrians?|peds?|strangers?|civilians?|anyone|street|person)\b|\bmugging\b/,
    with: words("rob robbing mug mugging hold stick up people someone somebody npc pedestrian ped stranger civilian anyone street person how random"),
  },
  {
    id: "attachments",
    ask: /\b(?:customi[sz]e|customi[sz]ing|modify|upgrade|mod)\b (?:a |an |any |my |your |the )*(?:guns?|weapons?|rifles?|pistols?)\b|\b(?:gun|weapon) (?:customi[sz]ation|mods|attachments|upgrades|skins?|wraps?)\b|\b(?:attachments?|suppressors?|silencers?|scopes?)\b/,
    with: words("customize customise customizing customization customisation modify upgrade mod gun weapon rifle pistol attachment suppressor silencer scope skin wrap add put attach buy get where how remove take off sight laser"),
  },
  {
    id: "loot-bags",
    ask: /\bhow (?:much|many)\b.*\b(?:loot|bags?|money bags?|cash)\b.*\b(?:carry|hold|take)\b|\b(?:bigger|larger|more) (?:bags?|backpacks?|inventory|loot|storage)\b|\bbackpacks?\b|\binventory\b|\b(?:stash|duffel|loot) bags?\b.*\b(?:carry|many|limit|size)\b|\bcarry more (?:loot|bags|money|items|stuff)\b/,
    with: words("much many loot bag money cash carry hold take bigger larger more backpack inventory storage stash duffel limit size increase upgrade buy get item space slot how"),
  },
  {
    id: "best-gun",
    ask: /\bbest (?:starter |early |assault )?(?:guns?|weapons?|rifles?|snipers?)\b|\b(?:most powerful|strongest) (?:guns?|weapons?)\b/,
    with: words("best most powerful strongest gun weapon rifle assault sniper early starter start overall buy what where"),
  },
  {
    id: "locks",
    ask: /\b(?:pick|picking|open|unlock|get through|get into|get past|break|kick)\b.*\b(?:locks?|locked (?:doors?|houses?|buildings?)|doors?)\b|\block ?pick(?:s|ing)?\b|\bsnap ?guns?\b|^locked doors?$/,
    not: /\b(?:car|vehicle|code|fairy)\b/,
    with: words("pick picking open unlock get through into past break kick in down lock locked door house building lockpick lockpicking snap gun snapgun tool where when how what is quietly use"),
  },

  // ── Things to do ──
  {
    id: "minigames",
    ask: /^(?:can|do|does|is|are)\b.*\b(?:bowl(?:ing)?|darts)\b|^(?:bowling|darts)$/,
    with: words("bowl bowling alley dart play go there"),
    say: "No. Bowling and darts didn't make it in. Rockstar says it ran out of time for darts. You can play pool, basketball, golf and mini golf, though.",
    show: true,
  },
  {
    id: "minigames",
    ask: /\bmini ?games?\b|\bwh(?:at|ich) sports\b/,
    with: words("mini game minigame sport play what many list there all"),
  },
  {
    id: "fishing",
    ask: /^(?:how|can|do|when|what)\b.*\bfish(?:ing)?\b/,
    not: /\b(?:best|sell|rarest|biggest|record|plan|secrets?|bounty|near|nearby|species|kinds?|types?|many)\b/,
    with: words("fish fishing go catch start unlock work rod get equip use lure how there jason lucia"),
  },
  {
    id: "drunk",
    ask: /\b(?:get|getting|be) (?:drunk|wasted|high|stoned)\b|\b(?:can|do|does)\b.*\b(?:drink|smoke|vape)\b/,
    not: /\b(?:eat|need|have to)\b/,
    with: words("get getting drunk wasted high stoned drink drinking alcohol beer smoke smoking cigarette cigar weed vape bar jason lucia in"),
  },
  {
    id: "hunting",
    ask: /^(?:how|can|do|when|is|what)\b.*\b(?:hunt|hunting)\b/,
    not: /\b(?:treasure|plan|start a|next|near|nearby|secrets?|bounty|trophy|trophies|best)\b/,
    with: words("hunt hunting go animal deer unlock open begin wildlife there do work how when"),
  },
  {
    id: "parachute",
    ask: /\bsky ?div(?:e|ing)\b/,
    with: words("skydive skydiving sky dive diving go jump out plane how"),
    say: "Yes. Fly up high, jump out, then press X, or A on Xbox, to open the parachute. You always have one when you fly.",
    show: true,
  },
  {
    id: "parachute",
    ask: /\bparachut(?:e|es|ing)\b/,
    not: /\b(?:nearest|closest|free parachutes)\b/,
    with: words("parachute parachuting get find buy open use deploy pull where button land steer there have how wear more"),
  },
  {
    id: "pets",
    ask: /\b(?:pet|stroke|petting)\b.*\b(?:dogs?|cats?|animals?|puppy|puppies)\b/,
    with: words("pet petting stroke dog cat animal puppy how button"),
    say: "Yes. Stand near a dog or a cat and hold L2, or LT on Xbox. Praise them until they come over, then press Triangle or Y.",
  },
  {
    id: "pets",
    ask: /\bpets?\b|\b(?:have|get|own|buy|adopt|keep)\b (?:a |an |my own )?(?:dogs?|cats?|puppy|snake)\b/,
    with: words("pet dog cat puppy snake have get own buy adopt keep there how"),
  },
  {
    id: "clothes",
    ask: /\bcustomi[sz](?:e|able|ation)\b.*\b(?:characters?|jason|lucia|appearance)\b|\b(?:character|appearance) customi[sz]ation\b|\b(?:create|make|design) (?:a |my |your )?(?:own )?character\b|\bchange\b.*\b(?:appearance|(?:jason|lucia|character)s? looks?)\b/,
    not: /\b(?:cops?|police|wanted)\b/,
    with: words("customize customise customizable customization customisation character jason lucia appearance look hair hairstyle create make design own change how"),
    say: "You can't design a character of your own. You can change what Jason and Lucia wear, their hair, their tattoos and Jason's beard.",
    next: ["Nearest clothes store", "Nearest hair salon"],
  },
  {
    id: "clothes",
    ask: /\b(?:change|changing|switch|save|swap)\b.*\b(?:clothes|clothing|outfits?)\b|\bwardrobe\b/,
    not: /\b(?:cops?|police|wanted)\b/,
    with: words("change changing switch save swap clothes clothing outfit different jason lucia wardrobe where how many have use"),
  },
  {
    id: "weight",
    ask: /\b(?:gain|lose|put on|build)\b.*\b(?:weight|muscles?|fat)\b|\bget(?:ting)? (?:fat|buff|big|bigger|strong|stronger|ripped|skinny|muscular|jacked|in shape|swole)\b|\b(?:weight|body|muscle|fitness) (?:system|types?|changes?)\b/,
    with: words("gain lose put on build weight muscle fat get getting buff big bigger strong stronger ripped skinny muscular jacked swole shape body fitness system type change jason lucia how there"),
  },
  {
    id: "movies",
    ask: /\b(?:watch|is there|are there|turn on)\b.*\b(?:tv|television|tv shows?|shows|channels?)\b/,
    with: words("watch tv television show channel turn on there cable how where"),
    say: "Yes. Safehouses have a TV, with channels such as Weazel and Megamundo. The movie theaters never open, though.",
  },
  {
    id: "movies",
    ask: /^(?:can|is|are|do|does|will)\b.*\b(?:movies?|cinemas?|theaters?|theatres?|films?)\b|\b(?:watch|see|go to)\b (?:a |the )?(?:movies?|films?|cinemas?)\b/,
    with: words("movie movies cinema theater theatre film tv go watch see open work there how"),
  },
  {
    id: "hurricanes",
    ask: /\btornado(?:s|es)?\b/,
    with: words("tornado tornadoes there have get real spawn how"),
    say: "Nobody has confirmed one. Hurricanes are real, though. They start once you've beaten the defenses at Freddie's bunker twice.",
    show: true,
  },
  {
    id: "hurricanes",
    ask: /\bhurricanes?\b|\btropical storms?\b/,
    with: words("hurricane tropical storm there have get start trigger cause make happen when unlock real how often weather flood see happening"),
  },
  {
    id: "hurricanes",
    ask: /\bweather\b.*\b(?:change|changes|dynamic|system|work|there)\b|\b(?:dynamic|changing|bad) weather\b|\bdoes it rain\b|\bis there (?:any )?(?:weather|rain)\b|\bthunder ?storms?\b/,
    with: words("weather change dynamic system work changing bad rain raining there thunder storm thunderstorm how does"),
    say: "The weather changes by itself, from sunshine to rain and thunderstorms. Hurricanes only come once you've beaten the defenses at Freddie's bunker twice.",
  },
  {
    id: "snow",
    ask: /\bsnow(?:s|ing|y)\b|^(?:is|are|does|do|will|can|when|where)\b.*\bsnow\b|^snow$|\b(?:christmas|xmas|holidays?|winter) (?:event|update|dlc|decorations?|stuff|content|gifts?|presents?|mode)\b|\b(?:event|update|celebrate|anything)\b.*\b(?:christmas|holidays?|xmas)\b|^(?:is|are|does|will|do|what)\b.*\b(?:christmas|xmas)\b/,
    not: /\b(?:house|home|boat|dog|poodle)\b/,
    with: words("snow snowing snowy christmas xmas holiday winter event update december there have do does get coming year special gift present decoration stuff content mode free celebrate day eve happening"),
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
      const all = topic.say ?? x.a;
      const said = YES_NO.test(t) ? all : all.replace(/^(?:Yes|No)(?:\. |, but )(\w)/, (_, c: string) => c.toUpperCase());
      // The next few from the same part of the page, after what goes with this one.
      const group = file.items.filter((y) => y.group === x.group);
      const from = group.indexOf(x);
      const first = topic.next ?? (topic.say && !topic.show ? [] : (x.followUps ?? []));
      const more = { href: `${BASICS_PAGE}#${x.id}`, label: "More quick answers" };
      const shown = topic.say && !topic.show ? undefined : showing(x.pins);
      return {
        act: shown?.act ?? { type: "link", ...more },
        ...(shown && { link: more, remember: shown.remember }),
        reply: {
          text: `${said}${x.confidence === "confirmed" ? "" : " (Reported, not official.)"}`,
          speak: said,
          chips: [...new Set([...first, ...[...group.slice(from + 1), ...group.slice(0, from)].map((y) => y.short)])].slice(0, first.length ? 4 : 3),
        },
      };
    },
  };
}

/** One pin opens. Several come up as a list. */
function showing(pins: string[] | undefined): Pick<Plan, "act" | "remember"> | undefined {
  if (!pins?.length) return undefined;
  if (pins.length > 1) return { act: { type: "list", ids: pins }, remember: { pinId: null, item: null, list: pins, listPos: -1 } };
  const [id, n] = pins[0].split("/");
  const item = n === undefined ? null : Number(n);
  return { act: { type: "pin", id, ...(item !== null && { item }) }, remember: { pinId: id, item, spoilerFor: null } };
}
