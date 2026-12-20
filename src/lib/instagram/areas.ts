/**
 * Var lägenheterna i Instagraminläggen får ligga.
 *
 * Inläggen ska visa fina lägenheter i bra områden, och **aldrig** ett utsatt
 * område. Därför finns två spärrar som båda måste släppa igenom en annons:
 *
 * 1. **Bara godkända områden.** En kommun står antingen med i sin helhet
 *    (kranskommunerna och Skåne) eller bara med namngivna stadsdelar
 *    (Stockholm, Göteborg, Uppsala, Malmö, Helsingborg). I en stadsdelskommun
 *    följer en annons utan stadsdel inte med: vi vet inte var den ligger.
 *    Kommuner som inte står här följer inte med alls.
 * 2. **En spärrlista per kommun** med Polisens utsatta områden och deras
 *    grannskap. Den gäller även i kommuner som står med i sin helhet, och den
 *    fångar stadsdelsnamn som råkar börja likadant som ett godkänt.
 *
 * Spärrlistan ligger per kommun och inte globalt: Österåker har en Gottsunda som
 * inte har med Uppsalas att göra. Hellre en fin lägenhet för lite än ett inlägg
 * för mycket – är du osäker på ett område, lägg det i spärrlistan.
 */

export const REGIONS = ["stockholm", "goteborg", "uppsala", "skane"] as const;
export type Region = (typeof REGIONS)[number];

export const REGION_NAME: Record<Region, string> = {
  stockholm: "Stockholm",
  goteborg: "Göteborg",
  uppsala: "Uppsala",
  skane: "Skåne",
};

interface KommunRule {
  region: Region;
  /** Bara de här stadsdelarna. Utelämnad = hela kommunen. */
  only?: string[];
  /** Aldrig de här, även om de skulle matcha något godkänt. */
  never?: string[];
}

const whole = (region: Region, never: string[] = []): KommunRule => ({ region, never });

const STOCKHOLM_FINE = [
  // Innerstaden
  "Östermalm", "Vasastaden", "Vasastan", "Norrmalm", "Kungsholmen", "Södermalm", "Gamla Stan",
  "Riddarholmen", "Skeppsholmen", "Djurgården", "Norra Djurgården", "Norra Djurgårdsstaden",
  "Ladugårdsgärdet", "Gärdet", "Hjorthagen", "Stadshagen", "Fredhäll", "Kristineberg", "Marieberg",
  "Lilla Essingen", "Stora Essingen", "Reimersholme", "Långholmen", "Södra Hammarbyhamnen",
  "Hammarby Sjöstad",
  // Bromma
  "Bromma", "Bromma Kyrka", "Abrahamsberg", "Alvik", "Äppelviken", "Ålsten", "Höglandet", "Nockeby",
  "Nockebyhov", "Olovslund", "Smedslätten", "Stora Mossen", "Traneberg", "Ulvsunda", "Riksby",
  "Mariehäll", "Åkeshov", "Åkeslund", "Beckomberga", "Eneby", "Norra Ängby", "Södra Ängby",
  // Söderort närmast stan
  "Liljeholmen", "Gröndal", "Aspudden", "Midsommarkransen", "Hägersten", "Hägerstensåsen",
  "Västertorp", "Mälarhöjden", "Långsjö", "Herrängen", "Långbro", "Älvsjö", "Årsta", "Johanneshov",
  "Enskede Gård", "Gamla Enskede", "Enskededalen", "Enskedefältet", "Stureby", "Hammarbyhöjden",
  "Björkhagen", "Kärrtorp", "Sköndal", "Svedmyra", "Tallkrogen", "Gubbängen",
  "Hässelby Villastad",
];

const STOCKHOLM_NEVER = [
  "Rinkeby", "Tensta", "Hjulsta", "Husby", "Akalla", "Kista", "Spånga", "Rågsved", "Hagsätra",
  "Högdalen", "Bandhagen", "Bredäng", "Skärholmen", "Vårberg", "Sätra", "Östberga", "Bagarmossen",
  "Farsta", "Fagersjö", "Hässelby Gård", "Hässelby Strand", "Vällingby", "Råcksta", "Grimsta",
];

const GOTEBORG_FINE = [
  "Centrum", "Inom Vallgraven", "Vasastaden", "Lorensberg", "Johanneberg", "Guldheden", "Landala",
  "Krokslätt", "Linnéstaden", "Olivedal", "Haga", "Annedal", "Masthugget", "Stigberget", "Majorna",
  "Kungsladugård", "Änggården", "Slottsskogen", "Örgryte", "Bö", "Lunden", "Stampen", "Heden",
  "Gårda", "Skår", "Kålltorp", "Torpa", "Kallebäck", "Härlanda", "Bagaregården", "Kärralund",
  "Eriksberg", "Lindholmen", "Sannegården", "Kvillebäcken", "Lundbyvassen", "Södra Älvstranden",
  "Frihamnen", "Askim", "Hovås", "Billdal", "Långedrag", "Önnered", "Fiskebäck", "Torslanda",
  "Älvsborg",
];

const GOTEBORG_NEVER = [
  "Angered", "Hammarkullen", "Hjällbo", "Gårdsten", "Gårdstensberget", "Lövgärdet", "Rannebergen",
  "Eriksbo", "Biskopsgården", "Norra Biskopsgården", "Bergsjön", "Kortedala", "Tynnered",
  "Grevegården", "Opaltorget", "Västra Frölunda", "Frölunda", "Länsmansgården", "Backa",
  "Hisings Backa", "Selma Lagerlöfs torg", "Ruddalen", "Kaverös", "Skogome", "Flatås", "Kannebäck",
];

const UPPSALA_FINE = [
  "Centrum", "Fjärdingen", "Kåbo", "Luthagen", "Fålhagen", "Svartbäcken", "Tiundaområdet",
  "Rosendal", "Kungsängen", "Norby", "Ekeby", "Polacksbacken", "Ulleråker", "Sunnersta", "Ultuna",
  "Vårdsätra", "Storvreta", "Gamla Uppsala", "Librobäck", "Börjetull", "Salabacke", "Löten",
  "Tunabackar", "Bergsbrunna", "Länna",
];

const UPPSALA_NEVER = ["Gottsunda", "Valsätra", "Stenhagen", "Kvarngärdet", "Sävja", "Gränby", "Nyby"];

const MALMO_FINE = [
  "Västra Hamnen", "Limhamn", "Bunkeflostrand", "Klagshamn", "Hyllie", "Ribersborg", "Fridhem",
  "Bellevue", "Slottsstaden", "Rönneholm", "Gamla Staden", "Innerstaden", "Centrum", "Davidshall",
  "Nyhamnen", "Husie", "Oxie", "Tygelsjö", "Kulladal", "Sibbarp", "Djupadal", "Strandgården",
];

const MALMO_NEVER = [
  "Rosengård", "Herrgården", "Törnrosen", "Örtagården", "Apelgården", "Kryddgården", "Seved",
  "Sofielund", "Södra Sofielund", "Lindängen", "Holma", "Kroksbäck", "Hermodsdal", "Nydala",
  "Gullviksborg", "Augustenborg", "Fosie", "Bellevuegården", "Möllevången", "Södra Innerstaden",
];

const HELSINGBORG_FINE = [
  "Centrum", "Norr", "Tågaborg", "Olympia", "Slottshöjden", "Ringstorp", "Råå", "Pålsjö", "Laröd",
  "Hittarp", "Domsten", "Viken", "Rydebäck", "Ödåkra", "Påarp", "Mörarp", "Gustavslund",
];

const HELSINGBORG_NEVER = [
  "Drottninghög", "Dalhem", "Planteringen", "Husensjö", "Fredriksdal", "Närlunda", "Söder",
  "Adolfsberg", "Elineberg",
];

const RULES: Record<string, KommunRule> = {
  // Stockholm med kranskommuner
  Stockholm: { region: "stockholm", only: STOCKHOLM_FINE, never: STOCKHOLM_NEVER },
  Danderyd: whole("stockholm"),
  Lidingö: whole("stockholm"),
  Täby: whole("stockholm"),
  Vaxholm: whole("stockholm"),
  Nacka: whole("stockholm", ["Fisksätra"]),
  Solna: whole("stockholm", ["Hagalund"]),
  Sundbyberg: whole("stockholm", ["Hallonbergen", "Rissne", "Ör"]),
  Sollentuna: whole("stockholm"),
  Vallentuna: whole("stockholm"),
  Österåker: whole("stockholm"),
  Ekerö: whole("stockholm"),
  Tyresö: whole("stockholm", ["Granängsringen"]),
  Värmdö: whole("stockholm"),

  // Göteborg med kranskommuner
  Göteborg: { region: "goteborg", only: GOTEBORG_FINE, never: GOTEBORG_NEVER },
  Mölndal: whole("goteborg"),
  Partille: whole("goteborg"),
  Kungsbacka: whole("goteborg"),
  Härryda: whole("goteborg"),
  Lerum: whole("goteborg"),
  Kungälv: whole("goteborg"),
  Öckerö: whole("goteborg"),
  Stenungsund: whole("goteborg"),
  Tjörn: whole("goteborg"),
  Ale: whole("goteborg"),
  Alingsås: whole("goteborg"),

  // Uppsala med kranskommuner
  Uppsala: { region: "uppsala", only: UPPSALA_FINE, never: UPPSALA_NEVER },
  Knivsta: whole("uppsala"),
  Enköping: whole("uppsala"),
  Håbo: whole("uppsala"),
  Östhammar: whole("uppsala"),
  Tierp: whole("uppsala"),
  Heby: whole("uppsala"),
  Älvkarleby: whole("uppsala"),

  // Skåne. Landskrona står inte med: centrum och Öster är utsatta områden.
  Malmö: { region: "skane", only: MALMO_FINE, never: MALMO_NEVER },
  Helsingborg: { region: "skane", only: HELSINGBORG_FINE, never: HELSINGBORG_NEVER },
  Kristianstad: whole("skane", ["Gamlegården", "Charlottesborg", "Näsby"]),
  Lund: whole("skane"),
  Bjuv: whole("skane"),
  Bromölla: whole("skane"),
  Burlöv: whole("skane"),
  Båstad: whole("skane"),
  Eslöv: whole("skane"),
  Hässleholm: whole("skane"),
  Höganäs: whole("skane"),
  Hörby: whole("skane"),
  Höör: whole("skane"),
  Klippan: whole("skane"),
  Kävlinge: whole("skane"),
  Lomma: whole("skane"),
  Osby: whole("skane"),
  Perstorp: whole("skane"),
  Simrishamn: whole("skane"),
  Sjöbo: whole("skane"),
  Skurup: whole("skane"),
  Staffanstorp: whole("skane"),
  Svalöv: whole("skane"),
  Svedala: whole("skane"),
  Tomelilla: whole("skane"),
  Trelleborg: whole("skane"),
  Vellinge: whole("skane"),
  Ystad: whole("skane"),
  Åstorp: whole("skane"),
  Ängelholm: whole("skane"),
  Örkelljunga: whole("skane"),
  "Östra Göinge": whole("skane"),
};

const norm = (s: string) => s.toLocaleLowerCase("sv").replace(/[-–]/g, " ").replace(/\s+/g, " ").trim();

/** Kommunerna i namnform utan "kommun" på slutet, oavsett hur källan skriver dem. */
const RULES_BY_NORM = new Map(Object.entries(RULES).map(([k, v]) => [norm(k), v]));

function ruleFor(kommun: string): KommunRule | undefined {
  return RULES_BY_NORM.get(norm(kommun).replace(/ (kommun|stad)$/, ""));
}

/** "Södermalm" godkänner "Södermalm" och "Södermalm Högalid", men inte "Södermalmsvägen". */
const startsWithName = (district: string, name: string) => {
  const n = norm(name);
  return district === n || district.startsWith(`${n} `);
};

/** Spärrlistan är striktare: namnet räcker någonstans i stadsdelen, som ett eget ord. */
const mentionsName = (district: string, name: string) => ` ${district} `.includes(` ${norm(name)} `);

/**
 * Regionen annonsen hör till, eller null om den inte får visas. Både stadsdel och
 * adress prövas mot spärrlistan, eftersom källorna ibland skriver området i
 * adressfältet.
 */
export function areaOf(l: { kommun: string; stadsdel: string; gatuadress?: string }): Region | null {
  const rule = ruleFor(l.kommun);
  if (!rule) return null;
  const district = norm(l.stadsdel ?? "");
  const address = norm(l.gatuadress ?? "");
  if (rule.never?.some((n) => mentionsName(district, n) || mentionsName(address, n))) return null;
  if (rule.only) {
    if (!district) return null;
    if (!rule.only.some((n) => startsWithName(district, n))) return null;
  }
  return rule.region;
}

/** Alla kommuner som kan ge inlägg – för databasfrågan, innan reglerna prövas. */
export const ALLOWED_KOMMUNER = Object.keys(RULES);

/**
 * Hur centralt en lägenhet ligger, från 0 (innerstaden) och utåt. Förslagen
 * sorteras på det först: finns det en lägenhet i innerstaden går den före en
 * med fler bilder i en förort. Spärrarna ovan gäller fortfarande – nivåerna
 * avgör bara ordningen bland det som redan får visas.
 *
 * Nivåerna, ungefär:
 * - 0 innerstaden
 * - 1 precis utanför (Essingeöarna, Hammarbyhöjden, Johanneshov, Solna …)
 * - 2 närförort (Bromma, söderort närmast stan, de närmaste kranskommunerna)
 * - 3 längre ut
 * - 4 kranskommuner längre bort
 * - 5 allt annat som får visas
 */
export const TIER_COUNT = 6;
const OUTSIDE_TIER = TIER_COUNT - 1;

interface TierRule {
  /** Nivå för stadsdelar som inte står i `districts`, och för hela kommunen. */
  base: number;
  /** Stadsdelarna per nivå. Index är nivån. */
  districts?: string[][];
}

const TIERS: Record<string, TierRule> = {
  Stockholm: {
    base: 3,
    districts: [
      [
        "Vasastaden", "Vasastan", "Norrmalm", "Östermalm", "Södermalm", "Kungsholmen", "Gamla Stan",
        "Riddarholmen", "Skeppsholmen", "Djurgården", "Ladugårdsgärdet", "Gärdet", "Stadshagen",
        "Fredhäll", "Kristineberg", "Marieberg", "Reimersholme", "Långholmen",
      ],
      [
        "Lilla Essingen", "Stora Essingen", "Hammarbyhöjden", "Johanneshov", "Hammarby Sjöstad",
        "Södra Hammarbyhamnen", "Hjorthagen", "Norra Djurgården", "Norra Djurgårdsstaden",
        "Liljeholmen", "Gröndal", "Årsta", "Alvik", "Traneberg",
      ],
      [
        "Aspudden", "Midsommarkransen", "Hägersten", "Hägerstensåsen", "Västertorp", "Enskede Gård",
        "Gamla Enskede", "Enskededalen", "Enskedefältet", "Björkhagen", "Kärrtorp", "Gubbängen",
        "Tallkrogen", "Svedmyra", "Bromma", "Abrahamsberg", "Äppelviken", "Höglandet", "Stora Mossen",
        "Ulvsunda", "Mariehäll", "Smedslätten", "Ålsten", "Nockeby", "Olovslund", "Riksby",
        "Åkeshov", "Åkeslund", "Beckomberga", "Eneby", "Norra Ängby", "Södra Ängby",
      ],
    ],
  },
  Solna: { base: 1 },
  Sundbyberg: { base: 2 },
  Lidingö: { base: 2 },
  Nacka: { base: 2 },
  Danderyd: { base: 3 },
  Sollentuna: { base: 3 },
  Täby: { base: 3 },
  Tyresö: { base: 4 },
  Ekerö: { base: 4 },
  Vallentuna: { base: 4 },
  Österåker: { base: 4 },
  Värmdö: { base: 4 },
  Vaxholm: { base: 4 },

  Göteborg: {
    base: 3,
    districts: [
      ["Centrum", "Inom Vallgraven", "Vasastaden", "Lorensberg", "Haga", "Linnéstaden", "Heden", "Stampen", "Olivedal", "Annedal", "Masthugget"],
      [
        "Johanneberg", "Guldheden", "Landala", "Stigberget", "Majorna", "Kungsladugård", "Gårda", "Bö",
        "Lunden", "Örgryte", "Krokslätt", "Södra Älvstranden", "Eriksberg", "Lindholmen", "Kvillebäcken",
        "Lundbyvassen", "Frihamnen", "Änggården", "Slottsskogen",
      ],
      ["Skår", "Kålltorp", "Torpa", "Kallebäck", "Härlanda", "Bagaregården", "Kärralund", "Sannegården"],
    ],
  },
  Mölndal: { base: 2 },
  Partille: { base: 3 },
  Kungsbacka: { base: 4 },
  Härryda: { base: 4 },
  Lerum: { base: 4 },
  Kungälv: { base: 4 },

  Uppsala: {
    base: 3,
    districts: [
      ["Centrum", "Fjärdingen", "Kåbo", "Luthagen", "Fålhagen", "Svartbäcken"],
      ["Kungsängen", "Tiundaområdet", "Rosendal", "Ekeby", "Norby", "Salabacke", "Polacksbacken", "Ulleråker", "Börjetull"],
      ["Sunnersta", "Ultuna", "Vårdsätra", "Gamla Uppsala", "Librobäck", "Löten", "Tunabackar", "Bergsbrunna", "Länna"],
    ],
  },
  Knivsta: { base: 4 },
  Enköping: { base: 4 },

  Malmö: {
    base: 3,
    districts: [
      ["Gamla Staden", "Innerstaden", "Centrum", "Davidshall", "Rönneholm", "Slottsstaden", "Västra Hamnen", "Nyhamnen"],
      ["Ribersborg", "Fridhem", "Bellevue", "Limhamn", "Hyllie"],
      ["Kulladal", "Djupadal", "Strandgården", "Sibbarp", "Husie"],
    ],
  },
  // Lund är en stad för sig, med centrum och universitet; källorna skriver
  // sällan stadsdel där, så hela kommunen får samma nivå.
  Lund: { base: 1 },
  Helsingborg: { base: 2, districts: [[], ["Centrum", "Norr", "Tågaborg", "Olympia"]] },
  Burlöv: { base: 3 },
  Lomma: { base: 3 },
  Staffanstorp: { base: 3 },
  Vellinge: { base: 3 },
};

const TIERS_BY_NORM = new Map(Object.entries(TIERS).map(([k, v]) => [norm(k), v]));

/** Hur centralt annonsen ligger, 0 = innerstaden. Annonser som inte får visas alls har ingen nivå här. */
export function tierOf(l: { kommun: string; stadsdel: string }): number {
  const rule = TIERS_BY_NORM.get(norm(l.kommun).replace(/ (kommun|stad)$/, ""));
  if (!rule) return OUTSIDE_TIER;
  const district = norm(l.stadsdel ?? "");
  if (district && rule.districts) {
    const hit = rule.districts.findIndex((names) => names.some((n) => startsWithName(district, n)));
    if (hit >= 0) return hit;
  }
  return rule.base;
}
