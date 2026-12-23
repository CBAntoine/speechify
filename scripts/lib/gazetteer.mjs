/**
 * Reads the open landmark list of gtadb.org (CC BY 4.0) and keeps the plain
 * facts we use: a place's name, what it is, its street and district, and the
 * real building it's modelled on. Its photos and its map drawing aren't used.
 *
 * A record looks like this:
 *   "L17": ["Name, Street, District, City", [x, y], photo, "Real name, Address", [lat, lng], photo, [tags], …]
 * x and y are metres east and north in the game's own world.
 */
import { norm } from "./place.mjs";
import { flat } from "./warp.mjs";

/** Scenery and signs: true, but nothing you'd look up or want a label for. */
const SCENERY =
  /^(?:(?:abandoned|empty|big|small|old|train|gas|cell|radio|office|gate|prison|bus|car|storage|container|parking|strip|guard|foot|entrance|marina|covered|excavator|rusty town) )*(?:bridge|footbridge|tunnel|tunnel entrance|parking lot|parking garage|car park|lot|tower lot|prison building|prison tower|container crane|crane|tanks?|water tank|cell tower|radio tower|radio mast|mast|lock|canal|river|lake|runway|docks?|warehouse|office building|building|gate building|silo|hangars?|garage|strip mall|construction site|under development|for rent|for lease|for sale|guard booth|guardhouse|booth|grandstands?|entrance|entrance sculpture|sign|billboard|mural|pool|ruins|park|cabin|house|gate|smokestacks?|chimneys?|substation|pipeline|train|train cars?|boat|sculpture|statue|fountain|bench|playground|shelter|shed|stage|gazebo|containers?|berth|interchange|intersection|level|platform|tents?)(?: ?\(?\d+\)?)?$|^(?:turn|berth|stage|hole|gate|dock|pier) \d+\w?$/i;

const STREET = /\b(?:st|street|ave|avenue|dr|drive|rd|road|blvd|boulevard|ln|lane|ct|court|pl|place|way|hwy|highway|cswy|causeway|ter|terrace|cir|circle|pkwy|parkway|expy|trail|trl|loop|walk)\.?(?: [nsew]{1,2})?$|^(?:historic )?(?:sr|us|i|cr|route|state road)[- ]?\d+\b/i;
export const isStreet = (part) => part.split("&").every((p) => STREET.test(p.trim()));

const LONG = {
  st: "Street", ave: "Avenue", dr: "Drive", rd: "Road", blvd: "Boulevard", ln: "Lane", ct: "Court", pl: "Place", hwy: "Highway",
  cswy: "Causeway", ter: "Terrace", cir: "Circle", pkwy: "Parkway", expy: "Expressway", trl: "Trail",
};
/** "Shore Dr" → "Shore Drive", "Atlantic Ave & Grape St" → both written out. */
export const longStreet = (s) =>
  s
    .split("&")
    .map((p) => p.trim().replace(/\b([A-Za-z]+)\.?$/, (w, x) => LONG[x.toLowerCase()] ?? w))
    .join(" & ");

const clean = (s) => s.replace(/\s+/g, " ").replace(/\s*\?+\s*$/, "").trim();

/** Slips of the keyboard in the source. */
const SPELLED = {
  "Port Gellhonr Fire Station": "Port Gellhorn Fire Station",
  "BAnner Hotel & Spa": "Banner Hotel & Spa",
  "Cole & SImmons": "Cole & Simmons",
  "Payday Loans Story": "Payday Loans Store",
  "Mount Hailes County Club": "Mount Hailes Country Club",
  "Tradidional Mexican Food": "Traditional Mexican Food",
  "Mexican Griss": "Mexican Grill",
  "Cahun Chicken Restaurant": "Cajun Chicken Restaurant",
  "This/That": "This / That",
  "Gray Storage Industrial Services small Warehouse": "Gray Storage Industrial Services Small Warehouse",
  "Tortoise Head Power Plant (1)": "Tortoise Head Power Plant",
};
/** More photos of one place. */
const AGAIN = new Set(["Tortoise Head Power Plant (2)", "Tortoise Head Power Plant (3)"]);
/** Rows of shops the source joined with a dash. Most have a slash, and plenty of names have a dash of their own. */
const ROWS = {
  "24/7/Bean Machine": ["24/7", "Bean Machine"],
  "Angel Wings Emporium-Deshay's Classic Cutz": ["Angel Wings Emporium", "Deshay's Classic Cutz"],
  "Broken Spines-Hobart Gallery-Eve Tanner": ["Broken Spines", "Hobart Gallery", "Eve Tanner"],
  "Bushy-Tails-Linda's Coffee Shop": ["Bushy-Tails", "Linda's Coffee Shop"],
  "Cool Beans-Sweet Thrills": ["Cool Beans", "Sweet Thrills"],
  "Dannel Bakery & Cafe-Lisette's Food Store": ["Dannel Bakery & Cafe", "Lisette's Food Store"],
  "Defeeted-Fashion Boutik": ["Defeeted", "Fashion Boutik"],
  "Diaz Dollar Store-J&M Multi Services-Liquor": ["Diaz Dollar Store", "J&M Multi Services", "Liquor"],
  "Dr Etna Stewart Optician-Capricorn Cafe-Tarot Gallery-Picturesque": ["Dr Etna Stewart Optician", "Capricorn Cafe", "Tarot Gallery", "Picturesque"],
  "Florist-Chang Thai & Sushi": ["Florist", "Chang Thai & Sushi"],
  "Hookah Lounge-Cell Center-Tattoo-Money Shift": ["Hookah Lounge", "Cell Center", "Tattoo", "Money Shift"],
  "Joseph Shaw Builders-Livingstone Dry Cleaners-B. Vaughn & Co. Insurance-A. Tucker Locksmith Services": ["Joseph Shaw Builders", "Livingstone Dry Cleaners", "B. Vaughn & Co. Insurance", "A. Tucker Locksmith Services"],
  "Key Lento Eating-Totally Amped": ["Key Lento Eating", "Totally Amped"],
  "Nellie's Diner-Mulberry Antiques-Chassé": ["Nellie's Diner", "Mulberry Antiques", "Chassé"],
  "Oma Ponya Tattoo-Matheo's Jewelry-Variety Store": ["Oma Ponya Tattoo", "Matheo's Jewelry", "Variety Store"],
  "Port Gellhorn Town Hall and Port Gellhorn Fire Station": ["Port Gellhorn Town Hall", "Port Gellhorn Fire Station"],
  "Ruth & Tamar's Market-Ewo A Botanica": ["Ruth & Tamar's Market", "Ewo A Botanica"],
  "The Juice Jam-El Chavalo": ["The Juice Jam", "El Chavalo"],
};

/** Places our own map calls something else: record → the label's name in data/places.json. */
export const LABELLED = {
  L40: "Hotel Boardwalk",
  L3813: "Tucker's Citrus Farms",
  L6556: "Friends of Freedom Memorial",
};
/** Modelled on a real building, but standing in another part of town: the casino from Little Havana is up by Waning Sands. */
export const ELSEWHERE = new Set(["L2030"]);
/** Listed as open, but only a closet is: PC Gamer tried every door of the casino. */
export const CLOSED = new Set(["L2030"]);
/** The address only gives a county, or a district too wide to help, but the guides say where: next to a label, or a spot on our map. */
export const NEAR = {
  L282: "Gellhorn Raceway",
  L2030: [-80.1805, 25.9755], // where the city ends and Waning Sands begins
  L4780: "Tallaloko Amphitheater",
  L5778: [-80.8912, 26.754], // on the lake shore, east of Ambrosia
  L7007: "Tallaloko Amphitheater",
};

/** Areas a landmark's address may name. A street or a building isn't one. */
const AREA = new Set(["neighborhood", "town", "city", "island", "county", "region", "park", "lake"]);
/** Smallest first: the district says more than the city. */
const SIZE = { neighborhood: 0, island: 1, town: 2, city: 3, park: 3, lake: 3, region: 4, county: 5 };
/** Its names for places we list under another one. */
const OTHER_NAMES = {
  "decor district": "Vice Decor District",
  "gellhorn international raceway": "Gellhorn Raceway",
  "riquezas key": "Riquezas Keys",
  buckskin: "Buckskin Swamp",
};

/** The parts after the name, sorted into a street, an area and the building it's inside. */
function readWhere(parts, index) {
  const find = (p) => index.find(OTHER_NAMES[norm(p)] ?? p);
  // "La Perle Vice City", "SR-27 Leonard County": a comma is missing.
  const split = parts.flatMap((p) => {
    if (find(p) || isStreet(p)) return [p];
    const words = p.split(" ");
    for (let i = 1; i < words.length; i++) {
      const [a, b] = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      if (find(b) && (isStreet(a) || find(a))) return [a, b];
    }
    return [p];
  });
  const street = split.find(isStreet) ?? null;
  const isArea = (p) => p && (AREA.has(p.type) || p.name === "Gellhorn Raceway" || /Airport$/.test(p.name));
  const areas = [...new Set(split.map(find).filter(isArea))];
  const within = split.find((p) => !isStreet(p) && !isArea(find(p)) && !/^(?:leonida|level \d+|vice ciry|\d+)$/i.test(p)) ?? null;
  return { street: street && longStreet(street), area: areas.sort((a, b) => (SIZE[a.type] ?? 1) - (SIZE[b.type] ?? 1))[0] ?? null, within };
}

/**
 * The named places in one record. None when nobody knows the name yet, when it's scenery, or when
 * it was only ever seen in the old leaks. Several when one photo shows a row of shops.
 */
export function read(id, record, index) {
  const [address, xy, , realAddress, realAt, , tags = []] = record;
  const [first, ...parts] = String(address ?? "").split(",").map(clean).map((x) => SPELLED[x] ?? x);
  const raw = String(address ?? "").split(",")[0].trim();
  if (!raw || /^["“_?]/.test(raw) || raw.includes("?")) return [];
  if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) return [];
  const tag = new Set(tags.map((t) => String(t).toLowerCase()));
  if (tag.has("//not-on-the-map") || tag.has("//todo_not_here?")) return [];
  if (tag.has("events") && !tags.some((t) => String(t).startsWith("#")) && !tag.has("enterable")) return [];

  const where = readWhere(parts.filter(Boolean), index);
  if (AGAIN.has(first)) return [];
  const shops = ROWS[first] ?? (/\w{3,}\/.*\w{3,}/.test(first) ? first.replace(/^24\/7\b/, "24-7").split("/").map((n) => clean(n).replace(/^24-7\b/, "24/7")).filter((n) => n.length > 2) : [first.replace(/ \((N|S)\)$/, (_, x) => (x === "N" ? " North" : " South"))]);
  return shops.flatMap((full) => {
    // "Kanu Kanu - Furniture": its name, and what the sign says it sells.
    const [, name, note] = (full.match(/^(.{2,}?) [-–] (.{4,})$/) ?? [null, full, null]).map((x) => SPELLED[x] ?? x);
    if (SCENERY.test(name)) return [];
    const real = readReal(name, realAddress, realAt, tag);
    const { kind, sure } = kindOf(name, note, shops.length > 1 ? new Set() : tag, where.within, shops.length > 1 ? null : real?.name, Boolean(where.street) || /^\d/.test(real?.street ?? ""));
    if (real && isMaybeHome(name, kind, real)) real.street = null;
    // In a row of shops the tags belong to one of them, and nobody wrote down which.
    return [{ id, name, note, kind: shops.length > 1 && kind === "place" ? "shop" : kind, sure, xy: xy.map((v) => v / 1000), ...where, enter: tag.has("enterable"), real }];
  });
}

/** Any landmark whose district is known, named or not: where it stands in the game and, if it copies a real building, where that is. */
export function readAnchor(id, record, index) {
  const [address, xy, , realAddress, realAt, , tags = []] = record;
  if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) return null;
  const tag = new Set(tags.map((t) => String(t).toLowerCase()));
  if (tag.has("//not-on-the-map") || tag.has("//todo_not_here?")) return null;
  const [, ...parts] = String(address ?? "").split(",").map(clean);
  const where = readWhere(parts.filter(Boolean), index);
  const real = readReal("", realAddress, realAt, tag);
  return { id, from: xy.map((v) => v / 1000), ...where, real, to: real && flat(real.at) };
}

/** Somebody's home. The town it's in is fine to say; the door isn't. */
const PRIVATE = /(?:'s?|’s?) (?:house|home|residence|mansion|trailer|apartment|cabin)$|\b(?:residence|mansion|manor|(?<!real )estate)$|\bapartment$/i;
/** A bare address in the country, or behind a family's name, may be where somebody lives. Its town is enough. */
const isMaybeHome = (name, kind, real) => !real.name && (kind === "house" || kind === "farm" || real.state !== "FL" || /^The \w+['’]s$/.test(name));
const STATES = { Florida: "FL", Floride: "FL", Georgia: "GA", California: "CA", "North Carolina": "NC" };
const stateOf = (part) => STATES[(part ?? "").replace(/ \d{5}$/, "")];
/** "3R6C+QHC Raiford": a map code instead of a street. */
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{4,}\+[23456789CFGHJMPQRVWX]{2,}\s*/i;

function readReal(name, address, at, tag) {
  if (!address || !Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) return null;
  if (tag.has("unconfirmed") || tag.has("uncomfirmed") || tag.has("fictional") || /\?|fictici?ous/i.test(address)) return null;
  const parts = address.split(",").map((p) => clean(clean(p).replace(PLUS_CODE, ""))).filter(Boolean);
  // Out in the wild there's a map code where the town would be: what's left is the place itself.
  const wild = parts.length === 1 && address.split(",").some((p) => PLUS_CODE.test(clean(p)));
  const us = /^(?:USA|U\.S\.A\.|United States)$/i.test(parts.at(-1));
  const country = us || wild || /\b[A-Z]{2}(?: \d{5})?$/.test(parts.at(-1)) || stateOf(parts.at(-1)) ? null : parts.at(-1);
  if (us || country) parts.pop();
  let state = null;
  if (!country) {
    const last = parts.at(-1) ?? "";
    state = stateOf(last) ?? last.match(/^([A-Z]{2})(?: \d{5}(?:-\d+)?)?$/)?.[1] ?? null;
    if (state) parts.pop();
    else state = "FL";
  }
  // Abroad, a postcode comes before or after the town.
  const city = parts.length && !wild ? clean(parts.pop().replace(/^\d{4,5} /, "").replace(/ [A-Z]{1,2}\d+\w? \d\w{2}$/, "")) : null;
  const door = parts.findIndex((p) => /^\d/.test(p));
  const street = door >= 0 ? parts[door].replace(/\s+(?:#|apt|ste|suite|unit)\b.*$/i, "").replace(/\s*#.*$/, "") : (parts.find(isStreet) ?? null);
  const called = parts.find((p, i) => i !== door && !/^\d/.test(p) && !isStreet(p) && norm(p) !== norm(city ?? "")) ?? null;
  const home = PRIVATE.test(name) && !called;
  if (!city && !called) return null;
  return {
    name: called,
    street: home ? null : street,
    city: city ?? null,
    state,
    country,
    home,
    gone: tag.has("demolished") ? "demolished" : tag.has("closed") ? "closed" : null,
    at: [at[1], at[0]],
  };
}

/** What the source's own labels say it is, most telling first. A "#" means the game's map has an icon for it. */
const TAGGED = [
  ["range", "#gunrange"], ["guns", "#guns guns"], ["stripclub", "#stripclub"], ["club", "#nightclub"], ["bar", "#bar bar #beer beer #drinks"],
  ["pawn", "#pawn pawn"], ["loans", "#loans loans"], ["bank", "#bank bank"], ["jewels", "#jewels jewels"], ["tattoo", "#tattoos tattoos"], ["hair", "#hair hair"],
  ["electronics", "#electronics electronics"], ["liquor", "#liquor liquor"], ["spray", "#paynspray paynspray #pay'n'spray"], ["carwash", "#carwash carwash"],
  ["modshop", "#modshop modshop"], ["garage", "#garage"], ["suits", "#formal formal"], ["shoes", "#shoes shoes"], ["sportswear", "#sportswear sportswear"],
  ["thrift", "#thrift thrift #bargain"], ["clothes", "#casual casual #streetwear #clothing clothes"], ["gas", "#gas gas"], ["convenience", "#convenience convenience"],
  ["supermarket", "supermarket"], ["fastfood", "#fastfood fastfood"], ["deli", "#deli #delit"], ["sweets", "#ice ice"], ["streetfood", "#streetfood"],
  ["hospital", "#hospital hospital"], ["pharmacy", "#pharmacy"], ["prison", "#jail prison"], ["police", "#police police"], ["gym", "#gym"], ["tennis", "#tennis"],
  ["golf", "#golf golf"], ["sport", "#racetrack racing #volleyball"], ["airport", "#airport #airbase #blimp"], ["station", "#train #metro #metromover"],
  ["souvenirs", "#souvenirs souvenirs"],
].map(([kind, tags]) => [kind, tags.split(" ")]);
/** Broad labels, used once the name has had its say. */
const TAGGED_BROADLY = [
  ["restaurant", "#food food restaurant"], ["hotel", "hotel"], ["marina", "marina"], ["sport", "sports"], ["church", "church"], ["park", "statepark park"],
  ["landmark", "#landmark landmark #sculpture sculpture #curiosity #curiosities"], ["nature", "natural"], ["apartments", "residential"], ["government", "government"],
  ["station", "transportation"], ["farm", "agriculture"], ["industry", "industrial utilities storage construction"], ["office", "office"], ["shop", "retail"], ["attraction", "leisure"], ["landmark", "public"],
].map(([kind, tags]) => [kind, tags.split(" ")]);

/** Its name says it. First match wins, so "Gun Barrel Bar" is a bar and "Oyster Bar" a bar too, but "Barge" isn't. */
const NAMED = [
  ["place", /\brestrooms?\b/i],
  ["bridge", /\b(?:(?:foot)?bridge|causeway)(?: \(.*\))?$/i],
  ["fire", /\bfire (?:&|and)? ?(?:rescue|station|department|dept|district|house)\b|\bemergency services\b/i],
  ["tennis", /\btennis\b/i],
  ["landmark", /\b(water ?tower|lifeguard tower|watch ?tower|lighthouse|observatory|observation tower|radome|welcome (?:sign|mural)|city sign|sign|radar (?:base|station))\b/i],
  ["industry", /\b(?:transformer|power|pumping|sub) ?station\b/i],
  ["attraction", /\b(big wheel|ferris wheel|sky ride|oceanarium)\b/i],
  ["range", /\b(shooting|gun|rifle|firing) range\b/i],
  ["guns", /\b(ammu-?nation|guns?|firearms?|ammo|armou?ry)\b(?!.*\b(?:bar|grill)\b)/i],
  ["pawn", /\b(?:pawn|empenos?)\b/i],
  ["loans", /\b(loans?|check cashing|cash advance|quick buck|cash flow)\b/i],
  ["bank", /\b(bank|fleeca|lombank|credit union)\b/i],
  ["spray", /\bpay ?'?n'? ?spray\b/i],
  ["carwash", /\b(car ?wash|auto ?wash)\b/i],
  ["tattoo", /\btattoos?\b/i],
  ["motel", /\b(motel|inn|hostel|lodge|guest ?house|cabins|bed (?:&|and) breakfast)\b/i],
  ["hotel", /\b(hotels?|resort|suites|aparthotel)\b/i],
  ["gas", /\b(gas station|gasoline|gas)\b/i],
  ["modshop", /\b(customs|custom shop|performance)\b/i],
  ["garage", /\b(auto|autos|automotive|motors|motorsports?|tires?|tyres?|body ?shop|collision|transmissions?|mechanics?|mufflers?|motorcycles?|scooters?|atvs?|garage|towing|car rentals?|rent-?a-?car|used cars|cars|dealership|autocare|autobody|detailing|auto ?parts)\b/i],
  ["hair", /\b(barbers?|barbershop|hair|salon|nails?|beauty|lash(?:es)?|brows?)\b/i],
  ["jewels", /\b(jewel(?:ers?|ry|lery|lers?)|diamonds?|gold (?:&|and) silver|watches)\b/i],
  ["liquor", /\b(liquors?|wines?|spirits)\b/i],
  ["pharmacy", /\b(pharmacy|farmacia|drug ?store)\b/i],
  ["hospital", /\b(?<!(?:animal|pet|veterinary) )(hospital|hospice)\b/i],
  ["clinic", /\b(blood cent(?:er|re)|clinic|medical|dentists?|dental|dds|doctor|health cent(?:er|re)|urgent care|optical|optometrist|chiropractic|vet|veterinary|animal hospital|rehab(?:ilitation)?|surgeon|cosmetic surgery|dermatology|dentistry|nutritionist)\b/i],
  ["gym", /\b(gym|fitness|boxing|martial arts|karate|yoga|pilates)\b/i],
  ["golf", /\b(golf|country club)\b/i],
  ["stripclub", /\b(strip club|gentlemen'?s club|cabaret)\b/i],
  ["club", /\b(night ?club|disco)\b/i],
  ["streetfood", /\b(food (?:truck|stand|cart)|hot ?dogs?|fruit stand|peanuts)\b/i],
  ["cafe", /\b(cafes?|caffe|coffee|cafeteria|espresso|tea house|tea room|bean machine)\b/i],
  ["sweets", /\b(bakery|ice ?cream|gelato|donuts?|doughnuts?|juice|jugos|smoothies?|chocolates?|chocolatier|candy|sweets|cheesecake|cupcakes?|cakes|pretzels|scoops|milk ?shakes?|creamery|baked goods|frozen yogh?urt|fro yo)\b/i],
  ["deli", /\b(deli|delicatessen|sandwich(?:es)?|subs)\b/i],
  ["fastfood", /\b(burgers?|pizza|pizzeria|tacos?|taqueria|wings|chicken|pollo|kebab|falafel|cluckin'? bell|up-n-atom|patties|fast food)\b/i],
  ["bar", /\b(bar|pub|saloon|tavern|lounge|cocktails?|brewery|brewing|taproom|beer|billiards|roadhouse)\b(?!-?b-?q)/i],
  ["restaurant", /\b(restaurante?|diner|grill|bistro|brasserie|sushi|bbq|bar-?b-?q|barbecue|steak ?house|steaks?|seafood|crab|shrimp|oysters?|clam|kitchen|trattoria|ristorante|cuisine|noodles?|ramen|waffles?|pancakes?|eat(?:ery|ing)|foods?|catering|crepes?|cantina|buffet|tapas|cucina|osteria|wok|curry|italian|cuban|mexican|chili|chop house|rib|ribs|fish fry)\b(?!.*\b(?:store|market|mart)\b)/i],
  ["supermarket", /\b(supermarket|megamart|grocer(?:y|ies|s)?|food (?:store|market)|shopwell)\b/i],
  ["convenience", /\b(24\/?7|market|mart|mini ?mart|convenience|bodega|corner (?:store|mkt)|stop'?n'?snack|food mart)\b/i],
  ["thrift", /\bthrift\b/i],
  ["shoes", /\b(shoes?|sneakers?|footwear|boots|shoe box)\b/i],
  ["sportswear", /\b(sportswear|sports? shop)\b/i],
  ["suits", /\b(menswear|suits|tailors?|tuxedos?|formalwear)\b/i],
  ["clothes", /\b(clothing|clothes|fashions?|apparel|boutiques?|boutik|bridal|bikinis?|swimwear|lingerie|couture|t-?shirts?|dress(?:es)?|denim|jeans|hats|eyewear|sunglasses|shades?|handbags?|threads|slacks)\b/i],
  ["electronics", /\b(electronics?|phones?|mobile phones?|wireless|computers?|cellular|audio|cameras?|video games?|sound)\b/i],
  ["police", /\b(police|sheriff'?s?|patrol|coast guard|border guard)\b/i],
  ["prison", /\b(prison|penitentiary|jail|detention|correctional)\b/i],
  ["airport", /\b(airport|airfield|air ?strip|heliport|helipad|hangar|air station|air ?base|seaplanes?|aviation|control tower|flight support)\b/i],
  ["station", /\b(station|metro ?(?:rail|mover)|bus (?:depot|terminal)|taxi|railroad|railway)\b(?!.*\b(?:radio|tv|fire|gas|power|research|pump(?:ing)?)\b)/i],
  ["marina", /\b(marina|marine|boat ?yard|boat ?works|boats?|shipyard|shipbuilding|dry dock|harbou?r|pier|port$|ferry|cruises?|yachts?|charters?|fisheries|watersports)\b/i],
  ["museum", /\b(museum|gallery|theat(?:er|re)s?|cinema|opera|playhouse|concert hall|auditorium|art center)\b/i],
  ["church", /\b(church|cathedral|chapel|temple|synagogue|mosque|ministries|ministry)\b/i],
  ["attraction", /\b(casino|zoo|aquarium|oceanarium|amusement|carnival|fun ?(?:palace|fair)|arcade|theme park|fairground|escape rooms?|adventures?|tours?|visitors? cent(?:er|re)|tourist information|bingo)\b/i],
  ["outdoors", /\b(surf|skate|skateboarding|dive|diving|scuba|bait|tackle|fishing|canoes?|kayaks?|paddle|cycles?|bikes?|bicycles?|hunting supplies)\b/i],
  ["sport", /\b(stadium|arena|raceway|speedway|race ?track|track|bowling|sports?|ballpark|field|volleyball|rodeo|mud club|go-?carting|polo club)\b/i],
  ["government", /\b(court ?house|city hall|town hall|post office|national mail|embassy|consulate|county office|department(?! store)|customs house|library|school|university|college|academy|community cent(?:er|re)|community hall|chamber of commerce|community outreach|sanitation)\b/i],
  ["farm", /\b(farms?|ranch|groves?|orchard|citrus|nursery|winery|vineyard|stables?|barn|breeders)\b/i],
  ["apartments", /\b(apartments?|apts?|condos?|condominiums?|residences|villas?|heights|living|lofts?|flats|mobile homes?|trailer park|rv park)\b/i],
  ["house", /(?:'s?|\b(?:deserted|christmas|halloween|spaceship|abandoned|old)) (?:house|home|residence|mansion|trailer|cabin)$|\b(?:residence|mansion|manor|(?<!real )estate)$|\bapartment$/i],
  ["mall", /\b(mini ?mall|mall|shopping cent(?:er|re))$/i],
  ["nature", /\b(river|creek|bayou|canal|bay|sound|straits?|bight|marsh|swamp|hole|pond|reservoir|keys?|islands?|isles?|canyon|pass|cave|caves|springs?|falls|reef|basin|inlet|cape|mount|mountain|hills?|sandbars|lagoon|gulch|hollow|valley|bluffs?|beach|lake)$/i],
  ["park", /\b(park|cemetery|graveyard|botanical garden|gardens?|sanctuary|preserve|campground|camp|trailhead|picnic area|recreation(?:al)? area)\b/i],
  ["mall", /\b(mall|minimall|plaza|shopping cent(?:er|re)|outlets?|marketplace)\b/i],
  ["landmark", /\b(memorial|monument|fountain|statue|sculpture|dam|ruins|mural|tree|landmark|shipwreck|wreck|arch|obelisk|clock|walls|mausoleum|totem)\b/i],
  ["souvenirs", /\b(souvenirs?|gifts?)\b/i],
  ["office", /\b(law|legal|lawyers?|attorneys?|insurance|realty|real estate|capital|invest(?:ments?|ors?)|financial|holdings|partners|consulting|architects?|media|news|broadcasting|agency|solutions|bail bonds?|notary|tax|accountants?|engineers|group|associates|enterprises?|corp(?:oration)?\.?|developments|travel|offices|immigration services|fm)\b/i],
  ["industry", /\b(warehouse|storage|industr(?:y|ies|ial)|logistics|factory|plant|mill|refinery|mining|construction|contracting|engineering|roofing|plumbing|electric(?:al)?|energy|power|propane|water treatment|waste|recycling|scrap|salvage|concrete|cement|aggregates|lumber|logging|sawmill|shipping|freight|cargo|distribution|metals|canning|labs?|laborator(?:y|ies)|research|bunker|lockup|equipment|substation|processing|packing|machining|carpentry|plastics|thermoplastic|paper company|data ?cent(?:er|re)|fracking|coal)\b/i],
  ["shop", /\b(shop|shops|copyshop|store|news ?stand|hobb(?:y|ies)|lavanderia|furniture|books?|bookstore|toys?|flowers?|florist|antiques?|hardware|supply|supplies|pets?|art|decor|flooring|tiles?|lighting|music|vinyl|records|smoke|smoker'?s|vape|vapes?|tobacco|cigars?|dollar|party|laundr(?:y|omat)|dry clean(?:ers|ing)|cleaners|print(?:s|ing)?|appliances?|mattress|carpets?|rugs?|candles?|perfume|fragrances?|novelt(?:y|ies)|psychic|collectibles|video|botanica|framers|framing|interiors|designs?|emporium|bazaar|provisions|graphics|gallery)\b/i],
  ["building", /\b(?:tower|building)$/i],
];

/** Said by the whole name, whatever the labels say: the bar of a hotel isn't a hotel, and its car park isn't either. */
const FIRST = [
  ["place", /^(?:abandoned|derelict) gas station$|\b(?:parking lot|car park|tunnel)$/i],
  ["garage", /\bparking (?:garage|deck)$/i],
  ["gas", /\bgas station\b/i],
  ["bar", /\b(?:poolside|pool|rooftop|lobby|wine|hotel) bar\b/i],
  ["government", /\branger station\b/i],
  ["shop", /\bflea market\b/i],
  ["industry", /\brefinery\b/i],
];
/** Looked at one by one: a stadium with a bank's name on it, a moored blimp, a jet ski doctor. */
const SORTED = {
  "Fleeca Field": "sport",
  "OG Sports": "sportswear",
  "Groovy Nautical Sports": "outdoors",
  "Thicc Herbie": "landmark",
  "Presidential Bunker": "landmark",
  "Port Gellhorn Smokestack": "landmark",
  "C0-B8 Capsule": "landmark",
  "Port Gellhorn Center of Praise & Purpose": "church",
  "Port Gellhorn Fire Station": "fire",
  "Vice Pass": "place",
  "SND Station": "place",
  "Golf Carts": "place",
  Railyard: "industry",
  "Tarot Gallery": "shop",
  "Grassrivers Visitor Center Statue": "landmark",
  "Angel Wings Emporium": "shop",
  "Deshay's Classic Cutz": "hair",
  "Temple Parks Offices": "office",
  "Maze Bank": "bank",
  "Bare With Me": "stripclub",
  Publichouse: "bar",
  "V-Rock Café": "restaurant",
  "Pitcher Lounge Sports Rock Café": "bar",
  "Mezzasega Espresso": "cafe",
  Mezzasega: "restaurant",
  "Wendy Hart": "clothes",
  "Groceries Lotto Beer": "convenience",
  "Globe Oil Food Center": "convenience",
  "The Grain of Truth": "supermarket",
  "Vice Ices": "sweets",
  "Wave Surgeon": "marina",
  "Candy Fish Cruises": "marina",
  "Paradise Wines Vineyards": "farm",
  "Fish Bits Seafood Processing": "industry",
  Porcelain: "shop",
  "Wholesale Furniture Outlet": "shop",
  "Hollow Earth Research Shop": "shop",
  "Immaginazione Customized Italian Interiors": "shop",
};

/** Kinds worth taking from the real building's name when the game's own name says nothing. */
const TWIN = new Set(["hotel", "motel", "cafe", "sweets", "fastfood", "restaurant", "bar", "pharmacy", "clinic", "church", "museum", "apartments", "supermarket", "marina", "hair", "clothes", "shoes", "electronics", "liquor", "gas"]);

/** "Eden Grove" and "The Golden Key" can be anything. What stands there decides. */
const VAGUE = new Set(["nature", "farm"]);
/** A 24/7 stays a shop, whatever it's tagged with. */
const SOLD = new Set(["convenience", "supermarket", "gas", "liquor", "fastfood", "restaurant", "bar", "hotel", "motel"]);

/** What it is, and whether the game's own map has an icon that says so. */
function kindOf(name, note, tag, within, twin, built) {
  const sorted = SORTED[name] ?? FIRST.find(([, re]) => re.test(note ? `${name} ${note}` : name))?.[0];
  if (sorted) return { kind: sorted, sure: true };
  const icon = TAGGED.find(([, tags]) => tags.some((t) => t.startsWith("#") && tag.has(t)))?.[0];
  return icon ? { kind: icon, sure: true } : { kind: byWords(name, note, tag, within, twin, built), sure: tag.has("hotel") };
}
function byWords(name, note, tag, within, twin, built) {
  const has = (tags) => tags.some((t) => tag.has(t));
  // "Café" reads as "Cafe".
  const words = (note ? `${name} ${note}` : name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  // The building it's modelled on: "The Gabriel South Beach Hotel" stands in the game as a hotel too.
  const model = twin ? NAMED.find(([k, re]) => TWIN.has(k) && re.test(twin))?.[0] : null;
  const named = NAMED.find(([k, re]) => re.test(words) && !(k === "nature" && built))?.[0];
  return (
    TAGGED.find(([, tags]) => has(tags))?.[0] ??
    (tag.has("natural") && !SOLD.has(named) && !/\b(park|dam|bridge)\b/i.test(name) ? "nature" : null) ??
    (model && VAGUE.has(named) ? model : named) ??
    TAGGED_BROADLY.find(([, tags]) => has(tags))?.[0] ??
    (within && /\b(?:mall|minimall|village|plaza|shoreline)\b/i.test(within) ? "shop" : null) ??
    model ??
    "place"
  );
}
