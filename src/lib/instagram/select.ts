import type { Listing } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DAY_MS } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import type { Market } from "@/lib/markets";
import { ALLOWED_KOMMUNER, OUTSIDE_TIER, STOCKHOLM_KOMMUNER, areaOf, tierOf, type Region } from "./areas";

/**
 * Instagram tar högst tio bilder i en karusell. Två av dem är våra: första fotot
 * en gång till utan banderoll, och slutbilden.
 */
export const MAX_PHOTOS = 8;
/** Färre bilder än så ger ett tunt inlägg. */
const MIN_PHOTOS = 4;
/**
 * Innerstaden och närmaste ringen (nivå 0–1 i `tierOf()`) räcker med två bilder.
 * Ägarens beslut 23 dec 2026: där är lägenheterna det vi helst visar, och med
 * fyra bilder som krav klarade ingen innerstadslägenhet urvalet.
 */
const MIN_PHOTOS_CENTRAL = 2;
const CENTRAL_TIER = 1;
const minPhotos = (tier: number) => (tier <= CENTRAL_TIER ? MIN_PHOTOS_CENTRAL : MIN_PHOTOS);
/** Annonsen ska gå att söka ett tag till när inlägget syns. */
const MIN_DAYS_LEFT = 2;
/**
 * Till och med närförort (nivå 0–2) räcker det att sista dagen är i morgon.
 * Annonserna där ligger ofta ute bara tre till fem dagar, och med ett dygns
 * fördröjning och två dagar kvar hann de knappt bli valbara.
 */
const SHORT_NOTICE_TIER = 2;
/** Äldre annonser än så är oftast redan bortvalda av alla som letar. */
const MAX_AGE_DAYS = 14;
/** HomeQ har ingen sista dag, och annonserna där ligger ute tills de är uthyrda. */
const MAX_AGE_DAYS_HOMEQ = 30;
/** Så långt bak räknas ett förslag som redan visat. */
const SHOWN_DAYS = 60;
/**
 * Ett område som publicerats vilar så här länge. Förmedlingarna lägger ut ett
 * nybygge som många annonser på olika adresser, så att bara stoppa samma hus
 * räckte inte: Väsjön kom tillbaka som förslag 1 tre dagar efter att Väsjön
 * publicerats, och Stavsnäs stod som alternativ samma dag som det gick ut.
 *
 * Fyra dagar, inte sju: Stockholm får två inlägg om dagen och har ett tiotal
 * områden nära stan med bilder. Med en vecka tog de slut, och resten blev
 * Södertälje och Sigtuna. Samma hus visas ändå aldrig två gånger.
 */
export const AREA_REST_DAYS = 4;
/**
 * Ett alternativ som inte valdes vilar så här länge. Annars kommer samma
 * lägenhet tillbaka som förslag 1 varje morgon, så länge den har bäst poäng.
 */
export const PROPOSAL_REST_DAYS = 3;

export interface Candidate {
  listing: Listing;
  region: Region;
  score: number;
  /** Hur centralt lägenheten ligger, 0 = innerstaden (`tierOf()`). */
  tier: number;
  /**
   * Vila: 0 = fri, 1 = föreslogs nyligen utan att
   * väljas, 2 = området är nyligen publicerat eller står på tur i ett annat
   * inlägg. Kandidater som vilar stryks inte, men 2 blir aldrig alternativ 1 i
   * ett inlägg som går ut av sig självt. Ordningen avgörs i `ranked()`.
   */
  rest: number;
  /**
   * När området senast visades, för det som vilar (`rest` 2): publiceringen
   * eller platsen det står på tur för. Det som visades längst sedan kommer
   * först när bara vilande områden finns kvar. 0 för det som inte vilar.
   */
  shownAt: number;
  /**
   * Har redan stått som förslag i något inlägg, eller en likadan i samma hus.
   * Kommer efter allt som inte visats, men stryks inte: med ett förbud tog
   * förslagen slut efter några tryck på "Föreslå nya", och det sista som var kvar
   * i Södertälje hade gått ut av sig självt.
   */
  seen: boolean;
}

/**
 * Området: kommun och stadsdel. "Väsjön, Sollentuna", "Stavsnäs, Värmdö", "Lund".
 * HomeQ skriver ofta ingen stadsdel, eller "Stockholm" för hela länet. Då delas
 * kommunen i rutor på drygt en kilometer – annars hade hela Stockholm räknats som
 * ett enda område, och vilat efter varje inlägg.
 */
export const areaKey = (l: { kommun: string; stadsdel: string; lat: number | null; lng: number | null }) => {
  const norm = (s: string) => s.toLocaleLowerCase("sv").replace(/\s+/g, " ").trim();
  const kommun = norm(l.kommun);
  const district = norm(l.stadsdel);
  const vague = !district || district === kommun || district === "stockholm";
  if (vague && l.lat != null && l.lng != null) return `${kommun}|${Math.round(l.lat * 80)},${Math.round(l.lng * 40)}`;
  return `${kommun}|${vague ? kommun : district}`;
};

/**
 * Hur lockande annonsen är. Bilderna väger tyngst – det är dem man ser – och
 * nyproduktion, balkong och en vettig storlek gör resten. Boplats Väst lämnar
 * bara ut små bilder (608 px bred), som blir suddiga i ett inlägg.
 *
 * Avgör ordningen **inom** en nivå. Läget går före: en innerstadslägenhet med
 * fyra bilder visas före en förortslägenhet med nio.
 */
function scoreOf(l: Listing, now: number): number {
  let s = Math.min(l.images.length, MAX_PHOTOS);
  if (l.nyproduktion) s += 4;
  if (l.balkong) s += 3;
  if (l.hiss) s += 1;
  if (l.antalRum != null && l.antalRum >= 2 && l.antalRum <= 4) s += 2;
  if (l.yta != null && l.yta >= 50) s += 1;
  if (now - l.firstSeenAt.getTime() < 4 * DAY_MS) s += 3;
  if (l.market === "vast") s -= 3;
  return s;
}

export interface CandidateOptions {
  /**
   * Bara annonser i den här kön. Stockholm tar även med HomeQ:s i länet: nära
   * stan har förmedlingen ofta bara en handfull med bilder.
   */
  market?: Market;
  /** Alla dörrar, inte bara den bästa per hus. */
  allDoors?: boolean;
  /**
   * Inlägg vars alternativ inte ska räknas som upptagna – de inlägg som får
   * nya alternativ, så att de inte tävlar med sig själva.
   */
  ignorePostId?: string | string[];
  /**
   * Ta även med annonser som redan föreslagits, och räkna inte andra öppna inläggs alternativ som upptagna. För ett förslag
   * på en bestämd annons: att den står som alternativ någon annanstans hindrar
   * inte, och dubbelpublicering stoppas ändå i `publishPost()`.
   */
  includeOpen?: boolean;
}

/** Inlägg som fortfarande kan publiceras. Deras alternativ är upptagna. */
const OPEN = ["pending", "publishing", "failed"];

/** Inlägg som är på väg ut: deras område vilar redan innan de publicerats. */
const UPCOMING = ["pending", "publishing"];

/**
 * Annonser som får visas på Instagram, mest centrala först och därefter bäst.
 *
 * - Bara godkända områden och aldrig utsatta områden (`areaOf()`).
 * - Inga special­köer: ungdom, student, senior och korttid är fel lägenheter
 *   att göra reklam med, eftersom de flesta som ser inlägget inte kan söka dem.
 * - Äldre än `PUBLIC_DELAY_HOURS`, så att den som klickar sig fram utan konto
 *   faktiskt ser annonsen på sajten. Ett yngre inlägg hade gått runt
 *   fördröjningen för utloggade.
 * - Minst två dagar kvar att söka, för de köer som har en sista dag. Nära stan
 *   räcker det att sista dagen är i morgon.
 * - **Aldrig en annons som redan publicerats**, och aldrig ett hus som redan
 *   visats – förmedlingarna lägger ofta ut tio likadana lägenheter i samma hus.
 * - Inte heller en annons eller ett hus som redan är alternativ i ett annat
 *   inlägg som väntar, så att två platser samma dag aldrig visar samma sak.
 * - I Stockholms län inget som ligger långt ut (`OUTSIDE_TIER`), utom när någon
 *   föreslår en bestämd annons.
 * - Det som redan föreslagits, eller en likadan i samma hus, märks ut (`seen`) och
 *   kommer sist.
 * - Vilan märks ut (`rest`): ett område som publicerats senaste
 *   `AREA_REST_DAYS` dagarna eller står på tur, och alternativ som föreslogs
 *   senaste `PROPOSAL_REST_DAYS` dagarna utan att väljas.
 *
 * Bara den bästa lägenheten per hus tas med, utom med `allDoors`: då finns
 * alla, för när någon valt en bestämd dörr duger den lika bra.
 */
export async function candidates(now = new Date(), opts: CandidateOptions = {}): Promise<Candidate[]> {
  const { market, allDoors = false, ignorePostId, includeOpen = false } = opts;
  const t = now.getTime();
  const ignored = [ignorePostId ?? []].flat();
  const notIgnored = ignored.length ? { id: { notIn: ignored } } : {};
  const [rows, published, open, recent, shown] = await Promise.all([
    prisma.listing.findMany({
      where: {
        active: true,
        kommun: { in: ALLOWED_KOMMUNER },
        ungdom: false,
        student: false,
        senior: false,
        korttid: false,
        hyra: { not: null },
        antalRum: { gte: 1 },
        firstSeenAt: { lte: new Date(t - PUBLIC_DELAY_HOURS * 3_600_000) },
        AND: [
          { OR: [{ annonseradTill: null }, { annonseradTill: { gt: now } }] },
          {
            OR: [
              { market: "homeq", firstSeenAt: { gte: new Date(t - MAX_AGE_DAYS_HOMEQ * DAY_MS) } },
              { market: { not: "homeq" }, firstSeenAt: { gte: new Date(t - MAX_AGE_DAYS * DAY_MS) } },
            ],
          },
          !market
            ? {}
            : market === "stockholm"
              ? { OR: [{ market }, { market: "homeq", kommun: { in: STOCKHOLM_KOMMUNER } }] }
              : { market },
        ],
      },
    }),
    prisma.instagramPost.findMany({ where: { status: "published" }, select: { listingId: true } }),
    includeOpen
      ? Promise.resolve([])
      : prisma.instagramPost.findMany({
          where: { status: { in: OPEN }, ...notIgnored },
          select: { listingId: true, options: true },
        }),
    prisma.instagramPost.findMany({
      where: {
        ...notIgnored,
        OR: [
          { status: "published", publishedAt: { gte: new Date(t - AREA_REST_DAYS * DAY_MS) } },
          { status: { in: UPCOMING } },
          { createdAt: { gte: new Date(t - PROPOSAL_REST_DAYS * DAY_MS) } },
        ],
      },
      select: { listingId: true, options: true, status: true, createdAt: true, publishedAt: true, slotAt: true },
    }),
    // Också inläggen i `ignorePostId`: det är just deras förslag som ska bytas ut.
    includeOpen
      ? Promise.resolve([])
      : prisma.instagramPost.findMany({
          where: { createdAt: { gte: new Date(t - SHOWN_DAYS * DAY_MS) } },
          select: { listingId: true, options: true, seen: true },
        }),
  ]);
  const usedIds = new Set([...published.map((p) => p.listingId), ...open.flatMap((p) => [p.listingId, ...p.options])]);
  // Det som publicerats eller står på tur låser sitt område. Det som föreslogs
  // nyligen vilar – också alternativen i ett inlägg som publicerades.
  const resting = recent.filter((p) => p.status === "published" || UPCOMING.includes(p.status));
  const proposed = recent.filter((p) => p.createdAt.getTime() >= t - PROPOSAL_REST_DAYS * DAY_MS).flatMap((p) => [p.listingId, ...p.options]);
  const shownIds = new Set(shown.flatMap((p) => [p.listingId, ...p.options, ...p.seen]));
  const known = await prisma.listing.findMany({
    where: { id: { in: [...new Set([...usedIds, ...resting.map((p) => p.listingId), ...proposed, ...shownIds])] } },
    select: { id: true, kommun: true, gatuadress: true, stadsdel: true, antalRum: true, lat: true, lng: true },
  });
  const byId = new Map(known.map((l) => [l.id, l]));
  const pick = (ids: Iterable<string>) => [...ids].flatMap((id) => byId.get(id) ?? []);
  // Husen räknas på adressen, så att en annan dörr i samma hus inte kommer tillbaka.
  const usedAddresses = new Set(pick(usedIds).map(addressKey));
  // Området och när det senast visades. Det som står på tur räknas till sin tid.
  const restingAreas = new Map<string, number>();
  for (const p of resting) {
    const l = byId.get(p.listingId);
    if (!l) continue;
    const at = (p.publishedAt ?? p.slotAt ?? p.createdAt).getTime();
    const area = areaKey(l);
    restingAreas.set(area, Math.max(at, restingAreas.get(area) ?? 0));
  }
  const proposedHouses = new Set(pick(proposed).map(addressKey));
  const shownTwins = new Set(pick(shownIds).map(twinKey));
  const best = new Map<string, Candidate>();
  for (const listing of rows) {
    if (usedIds.has(listing.id) || listing.images.length < MIN_PHOTOS_CENTRAL) continue;
    const tier = tierOf(listing);
    if (listing.images.length < minPhotos(tier)) continue;
    // Sista dagen är sparad som midnatt, så "efter nu" i frågan betyder i morgon eller senare.
    if (tier > SHORT_NOTICE_TIER && listing.annonseradTill && listing.annonseradTill.getTime() < t + MIN_DAYS_LEFT * DAY_MS) continue;
    const key = addressKey(listing);
    if (usedAddresses.has(key)) continue;
    const region = areaOf(listing);
    if (!region) continue;
    if (region === "stockholm" && tier >= OUTSIDE_TIER && !includeOpen) continue;
    const shownBefore = shownIds.has(listing.id) || shownTwins.has(twinKey(listing));
    const shownAt = restingAreas.get(areaKey(listing)) ?? 0;
    const rest = shownAt ? 2 : proposedHouses.has(key) ? 1 : 0;
    const candidate = { listing, region, score: scoreOf(listing, t), tier, rest, shownAt, seen: shownBefore };
    const seen = best.get(allDoors ? listing.id : key);
    const better = seen && (candidate.seen === seen.seen ? candidate.score > seen.score : !candidate.seen);
    if (!seen || better) best.set(allDoors ? listing.id : key, candidate);
  }
  return ranked([...best.values()]);
}

/**
 * Rangordningen, närmast stan först:
 *
 * 1. Nära (nivå 0–4) och inte nyligen publicerat, mest centrala först. Inom en
 *    nivå det som inte föreslagits nyligen, sedan de bästa.
 * 2. Nära men i ett område som vilar, längst sedan visat först.
 * 3. Det som redan visats som förslag (`seen`), i samma ordning.
 * 4. Långt ut (`OUTSIDE_TIER`), i samma ordning. Stockholms län har inget sådant.
 *
 * Läget går alltså före vilan. Förut var det tvärtom, och då kom Södertälje och
 * Sigtuna före Täby och Barkarby så fort de senare visats eller bara föreslagits.
 *
 * Med `shuffle` slumpas ordningen inom en nivå – för "Föreslå nya", som ska ge
 * något annat än förra gången. Områdena i `demote` kommer sist av det som ligger
 * nära, men fortfarande före det som ligger långt ut.
 */
export function ranked(
  list: Candidate[],
  { shuffle = false, random = Math.random, demote = [] as Iterable<string> } = {},
): Candidate[] {
  const jitter = new Map(list.map((c) => [c, shuffle ? random() : 0]));
  const demoted = new Set(demote);
  const far = (c: Candidate) => Number(c.tier >= OUTSIDE_TIER);
  const late = (c: Candidate) => Number(demoted.has(areaKey(c.listing)));
  const resting = (c: Candidate) => Number(c.rest === 2);
  return [...list].sort(
    (a, b) =>
      far(a) - far(b) ||
      Number(a.seen) - Number(b.seen) ||
      late(a) - late(b) ||
      resting(a) - resting(b) ||
      a.shownAt - b.shownAt ||
      a.tier - b.tier ||
      (shuffle ? jitter.get(a)! - jitter.get(b)! : a.rest - b.rest || b.score - a.score),
  );
}

/**
 * Fördelar en rangordnad lista på `slots` inlägg med högst `perSlot`
 * alternativ var, **ett område högst en gång** – inom ett inlägg och mellan
 * dem. Platserna turas om i rangordning, så att båda får bra alternativ.
 * Hellre färre alternativ än fem från samma nybygge. Områden i `takenAreas`
 * hoppas över helt.
 *
 * Alternativ 1 delas ut först, eftersom det publiceras av sig självt: ett nyligen
 * publicerat område (`rest` 2) får aldrig stå där. Resten fylls på i rangordning,
 * också med områden som vilar. Finns inget alternativ 1 blir platsen tom – utom
 * med `restingFirst`, för ett inlägg som inte publiceras av sig självt (se
 * `planToday()`).
 */
export function spread(
  list: Candidate[],
  slots: number,
  perSlot: number,
  takenAreas: Iterable<string> = [],
  { restingFirst = false } = {},
): Candidate[][] {
  const out: Candidate[][] = Array.from({ length: slots }, () => []);
  const taken = new Set(takenAreas);
  const place = (slot: Candidate[], c: Candidate) => {
    slot.push(c);
    taken.add(areaKey(c.listing));
  };
  for (const slot of out) {
    const first = list.find((c) => (restingFirst || c.rest < 2) && !taken.has(areaKey(c.listing)));
    if (first) place(slot, first);
  }
  for (const c of list) {
    const open = out.filter((s) => s.length > 0 && s.length < perSlot);
    if (open.length === 0) break;
    if (taken.has(areaKey(c.listing))) continue;
    // Den plats som har minst, och den tidigaste vid lika: 0, 1, 0, 1 …
    place(open.reduce((best, cur) => (cur.length < best.length ? cur : best)), c);
  }
  return out;
}

/** Samma hus: samma gatuadress i samma kommun, oavsett trappuppgång. */
export const addressKey = (l: { kommun: string; gatuadress: string }) =>
  `${l.kommun}|${l.gatuadress.toLocaleLowerCase("sv").replace(/\s+/g, " ").replace(/\s*[a-z]$/, "").trim()}`;

/** Likadana lägenheter: samma hus och lika många rum. De har oftast samma foton. */
const twinKey = (l: { kommun: string; gatuadress: string; antalRum: number | null }) => `${addressKey(l)}|${l.antalRum ?? ""}`;
