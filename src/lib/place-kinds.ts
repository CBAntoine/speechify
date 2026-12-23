/**
 * What a named place is: a tattoo parlor, a gas station, a pawn shop. Used for the places in
 * data/gazetteer.json by the build script, the map, the search box and the guide.
 */

/** Groups, for the dot colours and the lists on the pages. */
export const PLACE_GROUPS = {
  stay: { name: "Hotels and motels", color: "#b18cff" },
  home: { name: "Homes and towers", color: "#9aa8d6" },
  out: { name: "Bars and clubs", color: "#ff4f9a" },
  food: { name: "Restaurants, cafes and food", color: "#ff9f43" },
  store: { name: "Convenience, liquor and gas", color: "#ffd166" },
  guns: { name: "Gun stores and ranges", color: "#ff6f5e" },
  cars: { name: "Garages and car shops", color: "#4db2ff" },
  style: { name: "Clothes, hair and tattoos", color: "#ff8fc0" },
  money: { name: "Banks, pawn shops and jewelers", color: "#5cffb0" },
  shop: { name: "Other shops", color: "#e9ecff" },
  health: { name: "Hospitals, clinics and pharmacies", color: "#ff8a8a" },
  sport: { name: "Sports and gyms", color: "#6dfc9b" },
  travel: { name: "Airports, stations and marinas", color: "#4dd7ff" },
  public: { name: "Police, fire and government", color: "#6c9bff" },
  sight: { name: "Sights and landmarks", color: "#ffd9ea" },
  work: { name: "Offices, industry and storage", color: "#93a3bd" },
  nature: { name: "Rivers, bays and islands", color: "#8fd8ff" },
  other: { name: "Other places", color: "#c9d2ff" },
} as const;
export type PlaceGroup = keyof typeof PLACE_GROUPS;

export interface PlaceKindInfo {
  group: PlaceGroup;
  /** "Tattoo parlor". */
  one: string;
  /** "Tattoo parlors". */
  many: string;
  /** Other words people use for all of them, in singular. */
  says?: string[];
  /**
   * Words for some of them: a pizza place is one sort of fast food. Asked for those, only the places with
   * the pattern in their name, note or real name count.
   */
  some?: Record<string, string>;
  /** Other kinds that can be one of those as well. */
  also?: string[];
}

/** Where a car gets fixed, among all the garages: not a parking garage or a dealer. */
const MECHANIC = "auto (?:body|shop|center|repairs?|tuning)|autocare|autoshop|body ?shop|repair|tires|transmission|lento auto";

export const PLACE_KINDS = {
  hotel: { group: "stay", one: "Hotel", many: "Hotels", says: ["resort", "place to stay"] },
  motel: { group: "stay", one: "Motel", many: "Motels", says: ["inn", "hostel"] },
  apartments: { group: "home", one: "Apartment building", many: "Apartment buildings", says: ["apartment", "condo", "condominium", "flat"] },
  house: { group: "home", one: "House", many: "Houses", says: ["home", "residence"], some: { mansion: "mansion|estate", trailer: "trailer" } },
  building: { group: "home", one: "Tower or building", many: "Towers and buildings", says: ["tower", "skyscraper"] },
  bar: { group: "out", one: "Bar", many: "Bars", says: ["pub", "lounge", "tavern", "saloon", "beer"] },
  club: { group: "out", one: "Nightclub", many: "Nightclubs", says: ["club"] },
  stripclub: { group: "out", one: "Strip club", many: "Strip clubs", says: ["gentlemens club"] },
  restaurant: { group: "food", one: "Restaurant", many: "Restaurants", some: { steakhouse: "steak", "seafood restaurant": "seafood|fish|crab|sushi", seafood: "seafood|fish|crab|sushi", sushi: "sushi", diner: "diner", barbecue: "bbq|barbe", bbq: "bbq|barbe" }, also: ["fastfood", "streetfood", "bar"] },
  cafe: { group: "food", one: "Cafe", many: "Cafes", says: ["coffee shop", "coffee"] },
  fastfood: { group: "food", one: "Fast food", many: "Fast food places", some: { "burger place": "burger", "burger joint": "burger", burger: "burger", "pizza place": "pizz", pizza: "pizz", pizzeria: "pizz", "taco place": "taco", taco: "taco" }, also: ["restaurant", "streetfood", "bar"] },
  sweets: { group: "food", one: "Bakery or ice cream", many: "Bakeries and ice cream shops", some: { bakery: "baker|bread|cake|panader", "ice cream shop": "ice cream|gelat|frozen", "ice cream": "ice cream|gelat|frozen", "donut shop": "donut|doughnut", donut: "donut|doughnut", "candy store": "candy|sweets", "juice bar": "juice|smoothie" }, also: ["cafe", "streetfood"] },
  deli: { group: "food", one: "Deli", many: "Delis", says: ["sandwich shop"] },
  streetfood: { group: "food", one: "Street food", many: "Street food stands", says: ["food truck", "food stand", "hot dog stand"] },
  convenience: { group: "store", one: "Convenience store", many: "Convenience stores", says: ["corner store", "mini market", "snack"] },
  supermarket: { group: "store", one: "Supermarket", many: "Supermarkets", says: ["grocery store", "food market"] },
  gas: { group: "store", one: "Gas station", many: "Gas stations", says: ["petrol station", "gas", "fuel"] },
  liquor: { group: "store", one: "Liquor store", many: "Liquor stores", says: ["wine store", "booze", "alcohol"] },
  guns: { group: "guns", one: "Gun store", many: "Gun stores", says: ["weapon store", "ammu nation"] },
  range: { group: "guns", one: "Shooting range", many: "Shooting ranges", says: ["gun range"] },
  modshop: { group: "cars", one: "Mod shop", many: "Mod shops", says: ["custom shop", "tuning shop"] },
  spray: { group: "cars", one: "Paint shop", many: "Paint shops", says: ["pay n spray", "spray shop", "body shop", "car repair shop", "repair shop", "auto repair"] },
  carwash: { group: "cars", one: "Car wash", many: "Car washes" },
  garage: { group: "cars", one: "Garage or car shop", many: "Garages and car shops", says: ["garage"], some: { mechanic: MECHANIC, "auto shop": MECHANIC, "car shop": MECHANIC + "|motors|imports|dealer|autos|cars", "car dealer": "dealer|motors|auto sales|cars", "tire shop": "tire|tyre", "car rental": "rent", "parking garage": "parking" } },
  clothes: { group: "style", one: "Clothes store", many: "Clothes stores", says: ["clothing store", "fashion store", "boutique", "clothes"] },
  suits: { group: "style", one: "Formal wear", many: "Formal wear stores", says: ["suit store", "suit shop"] },
  shoes: { group: "style", one: "Shoe store", many: "Shoe stores", says: ["sneaker store", "shoes", "sneakers"] },
  sportswear: { group: "style", one: "Sportswear store", many: "Sportswear stores" },
  thrift: { group: "style", one: "Thrift store", many: "Thrift stores", says: ["second hand store"] },
  hair: { group: "style", one: "Hair or beauty salon", many: "Barbers and salons", says: ["barber", "barber shop", "hairdresser", "hair salon", "beauty salon", "haircut"], some: { "nail salon": "nail" } },
  tattoo: { group: "style", one: "Tattoo parlor", many: "Tattoo parlors", says: ["tattoo shop", "tattoo studio", "tattoo"] },
  bank: { group: "money", one: "Bank", many: "Banks", says: ["credit union"] },
  loans: { group: "money", one: "Loan store", many: "Loan stores", says: ["payday loan store", "check cashing"] },
  pawn: { group: "money", one: "Pawn shop", many: "Pawn shops", says: ["pawnbroker"] },
  jewels: { group: "money", one: "Jeweler", many: "Jewelers", says: ["jewelry store", "jewellery store", "watch store", "jewelry", "jewellery"] },
  electronics: { group: "shop", one: "Electronics store", many: "Electronics stores", some: { "phone store": "phone|mobile|cell", "computer store": "computer" } },
  mall: { group: "shop", one: "Mall or plaza", many: "Malls and plazas", says: ["mall", "plaza", "shopping center", "shopping mall", "strip mall"] },
  outdoors: { group: "shop", one: "Surf, skate or bait shop", many: "Surf, skate, bike and bait shops", some: { "surf shop": "surf", "skate shop": "skate", "dive shop": "dive|diving|scuba", "bait shop": "bait|tackle|fish", "bait and tackle": "bait|tackle|fish", "fishing shop": "bait|tackle|fish", "tackle shop": "bait|tackle|fish", "bike shop": "bike|cycle" }, also: ["shop", "sportswear"] },
  souvenirs: { group: "shop", one: "Souvenir shop", many: "Souvenir shops", says: ["gift shop"] },
  shop: { group: "shop", one: "Shop", many: "Shops", some: { "furniture store": "furniture", bookstore: "book", "book store": "book", "toy store": "toy", "pet store": "pet", "hardware store": "hardware", "flower shop": "flor|flower", laundry: "laundr", laundromat: "laundr", "smoke shop": "smoke|vape|tobac", "vape shop": "smoke|vape", "record store": "record|vinyl", "art store": "art" } },
  hospital: { group: "health", one: "Hospital", many: "Hospitals", says: ["emergency room"] },
  pharmacy: { group: "health", one: "Pharmacy", many: "Pharmacies", says: ["drugstore"] },
  clinic: { group: "health", one: "Clinic", many: "Clinics", says: ["doctor", "medical center"], some: { dentist: "dent", vet: "vet|animal" } },
  gym: { group: "sport", one: "Gym", many: "Gyms", says: ["fitness center"] },
  golf: { group: "sport", one: "Golf", many: "Golf courses", says: ["golf course"] },
  tennis: { group: "sport", one: "Tennis", many: "Tennis courts", says: ["tennis court"] },
  sport: { group: "sport", one: "Sports", many: "Sports places", some: { stadium: "stadium|arena|field", arena: "stadium|arena", "bowling alley": "bowl", "race track": "race|track|speedway", speedway: "race|track|speedway" }, also: ["attraction"] },
  airport: { group: "travel", one: "Airport", many: "Airports and airfields", says: ["airfield", "airstrip"], some: { heliport: "heli" } },
  station: { group: "travel", one: "Station", many: "Stations", some: { "train station": "train|rail|metro", "metro station": "metro|train", "bus station": "bus", "taxi company": "taxi|cab", taxi: "taxi|cab" } },
  marina: { group: "travel", one: "Marina", many: "Marinas and boatyards", says: ["boatyard", "harbor", "harbour"], some: { "boat rental": "rent|boat", "boat ramp": "ramp", pier: "pier" }, also: ["landmark"] },
  police: { group: "public", one: "Police", many: "Police stations", says: ["police station", "sheriff"] },
  fire: { group: "public", one: "Fire station", many: "Fire stations", says: ["fire department"] },
  prison: { group: "public", one: "Prison", many: "Prisons", says: ["jail"] },
  government: { group: "public", one: "Public office", many: "Public offices", some: { "city hall": "city hall|town hall", "post office": "post", courthouse: "court", library: "library", school: "school|college|universi|academy", college: "school|college|universi|academy", university: "school|college|universi|academy" } },
  church: { group: "sight", one: "Church", many: "Churches", says: ["chapel", "cathedral"] },
  museum: { group: "sight", one: "Museum or theater", many: "Museums and theaters", some: { museum: "museum", gallery: "galler", "art gallery": "galler", theater: "theat|cinema|playhouse", theatre: "theat|cinema|playhouse", cinema: "cinema|theat|movie", "movie theater": "cinema|theat|movie", opera: "opera" } },
  attraction: { group: "sight", one: "Attraction", many: "Attractions", some: { casino: "casino", zoo: "zoo", aquarium: "aquari|sea ?world", "theme park": "fun (?:palace|fair)|oceanarium|big wheel|sky ride", "amusement park": "fun (?:palace|fair)|oceanarium|big wheel|sky ride", carnival: "carnival|fair", "visitor center": "visitor|tourist", "tourist office": "visitor|tourist" }, also: ["hotel"] },
  bridge: { group: "sight", one: "Bridge", many: "Bridges", says: ["causeway", "footbridge"] },
  landmark: { group: "sight", one: "Landmark", many: "Landmarks", says: ["sight"], some: { sculpture: "sculpt|statue", statue: "sculpt|statue", monument: "monument|memorial", memorial: "monument|memorial", "water tower": "water tower", lighthouse: "lighthouse" } },
  park: { group: "sight", one: "Park", many: "Parks", some: { "state park": "state|national", cemetery: "cemet|grave", graveyard: "cemet|grave" } },
  nature: { group: "nature", one: "Natural spot", many: "Rivers, bays and islands", some: { river: "river", creek: "creek", canal: "canal", bay: "bay", island: "island|key|isle", canyon: "canyon", lake: "lake|reservoir|pond" } },
  farm: { group: "work", one: "Farm", many: "Farms", says: ["ranch"], some: { orchard: "orchard|grove|apple" } },
  industry: { group: "work", one: "Industry", many: "Industrial sites", says: ["factory"], some: { warehouse: "warehouse", "power plant": "power|energy", "power station": "power|energy", refinery: "refiner", storage: "storage|store n", "storage unit": "storage|store n" } },
  office: { group: "work", one: "Office or business", many: "Offices and businesses", says: ["office", "business"], some: { "law firm": "law|attorney", lawyer: "law|attorney", "real estate office": "real estate|realt", "insurance office": "insur" } },
  place: { group: "other", one: "Place", many: "Other places" },
} as const satisfies Record<string, PlaceKindInfo>;
export type PlaceKind = keyof typeof PLACE_KINDS;

export const KIND_IDS = Object.keys(PLACE_KINDS) as PlaceKind[];
export const kindInfo = (k: PlaceKind): PlaceKindInfo => PLACE_KINDS[k];
export const kindColor = (k: PlaceKind): string => PLACE_GROUPS[PLACE_KINDS[k].group].color;
