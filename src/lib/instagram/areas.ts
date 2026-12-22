/**
 * Var lägenheterna i Instagraminläggen får ligga.
 *
 * Inläggen ska visa fina lägenheter i bra områden, och **aldrig** ett utsatt
 * område. Därför finns tre spärrar som alla måste släppa igenom en annons:
 *
 * 1. **Bara godkända områden.** En kommun står antingen med i sin helhet
 *    (hela Stockholms län och Skåne) eller bara med namngivna stadsdelar
 *    (Göteborg, Uppsala, Malmö, Helsingborg). I en stadsdelskommun följer en
 *    annons utan stadsdel inte med: vi vet inte var den ligger. Kommuner som
 *    inte står här följer inte med alls.
 * 2. **En spärrlista per kommun** med Polisens utsatta områden och deras
 *    grannskap. Den gäller även i kommuner som står med i sin helhet, och den
 *    fångar stadsdelsnamn som råkar börja likadant som ett godkänt.
 *
 * Spärrlistan ligger per kommun och inte globalt: Österåker har en Gottsunda som
 * inte har med Uppsalas att göra.
 *
 * **Stockholms län** följer Polisens lista ("Utsatta områden i polisregion
 * Stockholm", 2025-12-01) och spärrar bara de områdena, aldrig hela kommuner –
 * ägarens beslut 22 dec 2026. Förut stod bara namngivna stadsdelar i Stockholms
 * stad med, och Södertälje, Botkyrka, Huddinge, Järfälla, Sigtuna, Haninge med
 * flera inte alls; då klarade bara fem områden i hela länet reglerna. Polisens
 * områden är ibland mindre än förmedlingens stadsdelar (Sångvägen i Jakobsberg,
 * Granängsringen i Bollmora, Visättra i "Flemingsberg"). Därför finns en tredje
 * spärr på koordinaterna (`NEVER_NEAR`). Kommer en ny lägesbild, uppdatera
 * listorna här. Hellre en fin lägenhet för lite än ett inlägg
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

/** Polisens utsatta och särskilt utsatta områden i Stockholms stad (2025). */
const STOCKHOLM_NEVER = [
  "Rinkeby", "Tensta", "Hjulsta", "Husby", "Hagsätra", "Rågsved", "Bredäng", "Vårberg", "Hässelby Gård",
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
  // Stockholms län. Spärrlistorna är Polisens områden, se överst.
  Stockholm: whole("stockholm", STOCKHOLM_NEVER),
  Botkyrka: whole("stockholm", ["Alby", "Fittja", "Hallunda", "Norsborg", "Storvreten"]),
  Danderyd: whole("stockholm"),
  Ekerö: whole("stockholm"),
  Haninge: whole("stockholm", ["Brandbergen", "Jordbro"]),
  Huddinge: whole("stockholm", ["Grantorp", "Visättra", "Skogås", "Vårby"]),
  Järfälla: whole("stockholm", ["Sångvägen", "Nibblevägen"]),
  Lidingö: whole("stockholm"),
  Nacka: whole("stockholm", ["Fisksätra"]),
  Norrtälje: whole("stockholm"),
  Nykvarn: whole("stockholm"),
  Nynäshamn: whole("stockholm"),
  Salem: whole("stockholm"),
  Sigtuna: whole("stockholm", ["Valsta"]),
  Sollentuna: whole("stockholm", ["Tureberg"]),
  Solna: whole("stockholm", ["Hagalund"]),
  Sundbyberg: whole("stockholm", ["Hallonbergen", "Rissne"]),
  Södertälje: whole("stockholm", ["Fornhöjden", "Geneta", "Hovsjö", "Lina", "Linahage", "Ronna", "Saltskog"]),
  Tyresö: whole("stockholm", ["Granängsringen"]),
  Täby: whole("stockholm"),
  "Upplands-Bro": whole("stockholm", ["Finnsta"]),
  "Upplands Väsby": whole("stockholm"),
  Vallentuna: whole("stockholm"),
  Vaxholm: whole("stockholm"),
  Värmdö: whole("stockholm"),
  Österåker: whole("stockholm"),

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

/**
 * 3. **Spärr på koordinaterna** för Polisens områden i Stockholms län: en
 *    annons inom `radius` meter från områdets mitt visas aldrig, vad
 *    förmedlingen än kallar stadsdelen. Visättravägen 32 står som
 *    "Flemingsberg" men ligger mitt i Visättra. Mittpunkterna kommer från
 *    OpenStreetMap och Polisens kartor (2025-12-01); radien täcker området med
 *    lite marginal hellre än för lite. Annonser utan koordinater prövas bara
 *    på namnet.
 */
const NEVER_NEAR: { name: string; lat: number; lng: number; radius: number }[] = [
  // Botkyrka
  { name: "Alby", lat: 59.2393, lng: 17.8448, radius: 800 },
  { name: "Fittja", lat: 59.2474, lng: 17.8607, radius: 700 },
  { name: "Hallunda/Norsborg", lat: 59.2436, lng: 17.8189, radius: 1000 },
  { name: "Storvreten", lat: 59.1941, lng: 17.8433, radius: 600 },
  // Stockholm
  { name: "Hagsätra", lat: 59.2625, lng: 18.0128, radius: 600 },
  { name: "Rågsved", lat: 59.2567, lng: 18.0284, radius: 600 },
  { name: "Hjulsta", lat: 59.3966, lng: 17.8882, radius: 500 },
  { name: "Husby", lat: 59.4082, lng: 17.9287, radius: 800 },
  { name: "Rinkeby", lat: 59.3883, lng: 17.9284, radius: 800 },
  { name: "Tensta", lat: 59.3948, lng: 17.8997, radius: 800 },
  { name: "Bredäng", lat: 59.2948, lng: 17.9334, radius: 700 },
  { name: "Vårberg", lat: 59.276, lng: 17.8907, radius: 700 },
  { name: "Hässelby gård", lat: 59.367, lng: 17.8439, radius: 600 },
  // Haninge
  { name: "Brandbergen", lat: 59.17, lng: 18.1688, radius: 700 },
  { name: "Jordbro", lat: 59.1424, lng: 18.1318, radius: 900 },
  // Huddinge
  { name: "Grantorp", lat: 59.2215, lng: 17.9406, radius: 550 },
  { name: "Visättra", lat: 59.2145, lng: 17.955, radius: 600 },
  { name: "Skogås", lat: 59.2194, lng: 18.1534, radius: 700 },
  { name: "Vårby", lat: 59.2651, lng: 17.8837, radius: 700 },
  // Järfälla och Upplands-Bro
  { name: "Sångvägen", lat: 59.4272, lng: 17.834, radius: 400 },
  { name: "Finnsta", lat: 59.5142, lng: 17.6487, radius: 500 },
  // Nacka och Tyresö
  { name: "Fisksätra", lat: 59.2922, lng: 18.2538, radius: 600 },
  { name: "Granängsringen", lat: 59.2366, lng: 18.2296, radius: 300 },
  // Sigtuna, Sollentuna, Solna, Sundbyberg
  { name: "Valsta", lat: 59.617, lng: 17.835, radius: 700 },
  { name: "Tureberg", lat: 59.4273, lng: 17.9463, radius: 500 },
  { name: "Hagalund", lat: 59.3619, lng: 18.0104, radius: 500 },
  { name: "Hallonbergen", lat: 59.3745, lng: 17.9691, radius: 500 },
  { name: "Rissne", lat: 59.3756, lng: 17.9407, radius: 500 },
  // Södertälje
  { name: "Fornhöjden", lat: 59.1929, lng: 17.6646, radius: 500 },
  { name: "Geneta", lat: 59.1914, lng: 17.5832, radius: 600 },
  { name: "Hovsjö", lat: 59.1784, lng: 17.5969, radius: 700 },
  { name: "Lina", lat: 59.2108, lng: 17.5918, radius: 650 },
  { name: "Ronna", lat: 59.2022, lng: 17.5898, radius: 600 },
  { name: "Saltskog", lat: 59.1794, lng: 17.6308, radius: 500 },
];

/** Avstånd i meter, tillräckligt noga på några kilometer. */
function metersBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const x = (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180) * 111_320;
  const y = (lat2 - lat1) * 110_540;
  return Math.hypot(x, y);
}

/** Polisens område som annonsen ligger i eller nära, om något. */
export function nearVulnerableArea(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if (lat == null || lng == null) return null;
  return NEVER_NEAR.find((a) => metersBetween(a.lat, a.lng, lat, lng) <= a.radius)?.name ?? null;
}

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
 * adressfältet, och koordinaterna mot `NEVER_NEAR`.
 */
export function areaOf(l: {
  kommun: string;
  stadsdel: string;
  gatuadress?: string;
  lat?: number | null;
  lng?: number | null;
}): Region | null {
  const rule = ruleFor(l.kommun);
  if (!rule) return null;
  if (nearVulnerableArea(l.lat, l.lng)) return null;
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
  Huddinge: { base: 3 },
  Järfälla: { base: 3 },
  Botkyrka: { base: 4 },
  Haninge: { base: 4 },
  Sigtuna: { base: 4 },
  Södertälje: { base: 4 },
  "Upplands Väsby": { base: 4 },
  "Upplands-Bro": { base: 4 },
  Salem: { base: 4 },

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
