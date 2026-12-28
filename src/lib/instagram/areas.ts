/**
 * Var lägenheterna i Instagraminläggen får ligga.
 *
 * Inläggen får visa lägenheter i hela kommuner, men **aldrig** i ett utsatt
 * område. Därför finns tre spärrar som alla måste släppa igenom en annons:
 *
 * 1. **Bara kommuner som står här.** De står med i sin helhet: hela Stockholms
 *    län, Göteborg, Uppsala och Skåne med kranskommuner. Kommuner utanför
 *    köernas regioner (Gävle, Västerås, Strängnäs …) följer inte med – de hade
 *    fått fel hashtagg för regionen.
 * 2. **En spärrlista per kommun** med Polisens utsatta och särskilt utsatta
 *    områden, prövad mot både stadsdel och adress. Den ligger per kommun och
 *    inte globalt: Österåker har en Gottsunda som inte har med Uppsalas att göra.
 * 3. **En spärr på koordinaterna** (`NEVER_NEAR`), eftersom förmedlingens
 *    stadsdelar ibland är större än Polisens områden: Visättravägen 32 står som
 *    "Flemingsberg", och "Angered" omsluter Hjällbo och Hammarkullen.
 *
 * Bara Polisens områden spärras, aldrig hela kommuner eller stadsdelar runt
 * omkring – ägarens beslut 22 dec 2026. Förut stod bara namngivna stadsdelar
 * med i Stockholm, Göteborg, Uppsala, Malmö och Helsingborg, och tolv kommuner i
 * Stockholms län inte alls; då klarade fem områden i hela länet reglerna.
 * Listorna följer Polisens lägesbild 2025-12-01 (regionerna Stockholm, Väst,
 * Mitt och Syd). Kommer en ny, uppdatera listorna och mittpunkterna här.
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
  /** Polisens utsatta områden i kommunen. */
  never?: string[];
}

const whole = (region: Region, never: string[] = []): KommunRule => ({ region, never });

/** Polisens utsatta och särskilt utsatta områden i Stockholms stad (2025). */
const STOCKHOLM_NEVER = [
  "Rinkeby", "Tensta", "Hjulsta", "Husby", "Hagsätra", "Rågsved", "Bredäng", "Vårberg", "Hässelby Gård",
];

/** Polisens utsatta och särskilt utsatta områden i Göteborg (2025). */
const GOTEBORG_NEVER = [
  "Biskopsgården", "Hisings Backa", "Bergsjön", "Gårdsten", "Gårdstensberget", "Hammarkullen", "Hjällbo",
  "Lövgärdet", "Tynnered", "Grevegården", "Opaltorget",
];

/** Polisens utsatta område i Uppsala (2025). */
const UPPSALA_NEVER = ["Gottsunda"];

/**
 * Polisens utsatta och särskilt utsatta områden i Malmö (2025). Herrgården,
 * Törnrosen, Örtagården, Apelgården och Kryddgården är delar av Rosengård.
 */
const MALMO_NEVER = [
  "Rosengård", "Herrgården", "Törnrosen", "Örtagården", "Apelgården", "Kryddgården", "Nydala", "Hermodsdal",
  "Lindängen", "Holma", "Kroksbäck", "Södra Sofielund", "Seved",
];

/** Polisens utsatta områden i Helsingborg (2025). */
const HELSINGBORG_NEVER = ["Dalhem", "Drottninghög", "Fredriksdal", "Söder"];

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
  Göteborg: whole("goteborg", GOTEBORG_NEVER),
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
  Uppsala: whole("uppsala", UPPSALA_NEVER),
  Knivsta: whole("uppsala"),
  Enköping: whole("uppsala"),
  Håbo: whole("uppsala"),
  Östhammar: whole("uppsala"),
  Tierp: whole("uppsala"),
  Heby: whole("uppsala"),
  Älvkarleby: whole("uppsala"),

  // Skåne
  Malmö: whole("skane", MALMO_NEVER),
  Helsingborg: whole("skane", HELSINGBORG_NEVER),
  Kristianstad: whole("skane", ["Gamlegården"]),
  Landskrona: whole("skane", ["Karlslund"]),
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

  // Göteborg
  { name: "Biskopsgården", lat: 57.7262, lng: 11.8891, radius: 900 },
  { name: "Hisings Backa", lat: 57.7476, lng: 11.9828, radius: 700 },
  { name: "Västra Bergsjön", lat: 57.7596, lng: 12.0547, radius: 700 },
  { name: "Östra Bergsjön", lat: 57.7558, lng: 12.0608, radius: 700 },
  { name: "Gårdsten", lat: 57.804, lng: 12.03, radius: 600 },
  { name: "Hammarkullen", lat: 57.78, lng: 12.0366, radius: 600 },
  { name: "Hjällbo", lat: 57.7692, lng: 12.021, radius: 600 },
  { name: "Lövgärdet", lat: 57.8155, lng: 12.0407, radius: 500 },
  { name: "Tynnered/Grevegården/Opaltorget", lat: 57.6442, lng: 11.8995, radius: 800 },
  // Uppsala
  { name: "Gottsunda", lat: 59.8092, lng: 17.6262, radius: 800 },
  // Skåne
  { name: "Rosengård", lat: 55.5873, lng: 13.0469, radius: 900 },
  { name: "Nydala/Hermodsdal/Lindängen", lat: 55.5646, lng: 13.0172, radius: 1000 },
  { name: "Holma/Kroksbäck", lat: 55.5745, lng: 12.9783, radius: 800 },
  { name: "Södra Sofielund/Seved", lat: 55.5829, lng: 13.0149, radius: 500 },
  { name: "Dalhem/Drottninghög/Fredriksdal", lat: 56.0631, lng: 12.7338, radius: 1000 },
  { name: "Söder (Helsingborg)", lat: 56.0334, lng: 12.6864, radius: 500 },
  { name: "Gamlegården", lat: 56.0588, lng: 14.1577, radius: 500 },
  { name: "Karlslund", lat: 55.8911, lng: 12.8386, radius: 500 },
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
  return rule.region;
}

/** Alla kommuner som kan ge inlägg – för databasfrågan, innan reglerna prövas. */
export const ALLOWED_KOMMUNER = Object.keys(RULES);
export const STOCKHOLM_KOMMUNER = ALLOWED_KOMMUNER.filter((k) => RULES[k].region === "stockholm");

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
 * - 5 långt ut: allt annat som får visas, och i Stockholms län allt som ligger mer
 *   än `STOCKHOLM_FAR_KM` från city (Södertälje, Märsta, Stavsnäs …)
 */
export const TIER_COUNT = 6;
/** Långt ut. Visas bara när inget närmare finns, se `ranked()` i `select.ts`. */
export const OUTSIDE_TIER = TIER_COUNT - 1;

/**
 * Kommunen räcker inte för att avgöra avståndet: Gustavsberg och Stavsnäs ligger
 * båda i Värmdö, men det ena är 20 km från city och det andra 40.
 */
const STOCKHOLM_CITY = { lat: 59.3326, lng: 18.0649 };
const STOCKHOLM_FAR_KM = 25;
/**
 * Nivån efter avståndet, i kilometer: index är nivån. HomeQ skriver sällan stadsdel,
 * så "Stockholm" kan vara både Vasastan och Hässelby. Gäller bara uppåt: en
 * stadsdel som står i listan nedan får aldrig sämre nivå av sitt avstånd.
 */
const STOCKHOLM_TIER_KM = [4, 7, 11, 17, STOCKHOLM_FAR_KM];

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
  Sigtuna: { base: OUTSIDE_TIER },
  Södertälje: { base: OUTSIDE_TIER },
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
export function tierOf(l: { kommun: string; stadsdel: string; lat?: number | null; lng?: number | null }): number {
  const rule = TIERS_BY_NORM.get(norm(l.kommun).replace(/ (kommun|stad)$/, ""));
  if (!rule) return OUTSIDE_TIER;
  let byDistance = OUTSIDE_TIER;
  if (ruleFor(l.kommun)?.region === "stockholm" && l.lat != null && l.lng != null) {
    const km = metersBetween(STOCKHOLM_CITY.lat, STOCKHOLM_CITY.lng, l.lat, l.lng) / 1000;
    byDistance = STOCKHOLM_TIER_KM.findIndex((max) => km <= max);
    if (byDistance < 0) return OUTSIDE_TIER;
  }
  const district = norm(l.stadsdel ?? "");
  if (district && rule.districts) {
    const hit = rule.districts.findIndex((names) => names.some((n) => startsWithName(district, n)));
    if (hit >= 0) return Math.min(hit, byDistance);
  }
  return Math.min(rule.base, byDistance);
}
