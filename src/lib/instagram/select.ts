import type { Listing } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DAY_MS } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import type { Market } from "@/lib/markets";
import { ALLOWED_KOMMUNER, areaOf, tierOf, type Region } from "./areas";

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
/** Äldre annonser än så är oftast redan bortvalda av alla som letar. */
const MAX_AGE_DAYS = 14;
/**
 * Ett område som publicerats vilar så här länge. Förmedlingarna lägger ut ett
 * nybygge som många annonser på olika adresser, så att bara stoppa samma hus
 * räckte inte: Väsjön kom tillbaka som förslag 1 tre dagar efter att Väsjön
 * publicerats, och Stavsnäs stod som alternativ samma dag som det gick ut.
 */
export const AREA_REST_DAYS = 7;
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
   * Vila, sorteras före allt annat: 0 = fri, 1 = föreslogs nyligen utan att
   * väljas, 2 = området är nyligen publicerat eller står på tur i ett annat
   * inlägg. Kandidater som vilar stryks inte – en kö med litet utbud ska ändå
   * få förslag – men de kommer sist.
   */
  rest: number;
  /**
   * När området senast visades, för det som vilar (`rest` 2): publiceringen
   * eller platsen det står på tur för. Det som visades längst sedan kommer
   * först när bara vilande områden finns kvar. 0 för det som inte vilar.
   */
  shownAt: number;
}

/** Området: kommun och stadsdel. "Väsjön, Sollentuna", "Stavsnäs, Värmdö", "Lund". */
export const areaKey = (l: { kommun: string; stadsdel: string }) => {
  const norm = (s: string) => s.toLocaleLowerCase("sv").replace(/\s+/g, " ").trim();
  return `${norm(l.kommun)}|${norm(l.stadsdel || l.kommun)}`;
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
  /** Bara annonser i den här kön. */
  market?: Market;
  /** Alla dörrar, inte bara den bästa per hus. */
  allDoors?: boolean;
  /**
   * Inlägg vars alternativ inte ska räknas som upptagna – de inlägg som får
   * nya alternativ, så att de inte tävlar med sig själva.
   */
  ignorePostId?: string | string[];
  /**
   * Räkna inte andra öppna inläggs alternativ som upptagna. För ett förslag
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
 * - Minst två dagar kvar att söka, för de köer som har en sista dag.
 * - **Aldrig en annons som redan publicerats**, och aldrig ett hus som redan
 *   visats – förmedlingarna lägger ofta ut tio likadana lägenheter i samma hus.
 * - Inte heller en annons eller ett hus som redan är alternativ i ett annat
 *   inlägg som väntar, så att två platser samma dag aldrig visar samma sak.
 * - Sist kommer det som vilar (`rest`): ett område som publicerats senaste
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
  const [rows, published, open, recent] = await Promise.all([
    prisma.listing.findMany({
      where: {
        active: true,
        ...(market ? { market } : {}),
        kommun: { in: ALLOWED_KOMMUNER },
        ungdom: false,
        student: false,
        senior: false,
        korttid: false,
        hyra: { not: null },
        antalRum: { gte: 1 },
        firstSeenAt: { lte: new Date(t - PUBLIC_DELAY_HOURS * 3_600_000), gte: new Date(t - MAX_AGE_DAYS * DAY_MS) },
        OR: [{ annonseradTill: null }, { annonseradTill: { gte: new Date(t + MIN_DAYS_LEFT * DAY_MS) } }],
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
  ]);
  const usedIds = new Set([...published.map((p) => p.listingId), ...open.flatMap((p) => [p.listingId, ...p.options])]);
  // Det som publicerats eller står på tur låser sitt område. Det som föreslogs
  // nyligen vilar – också alternativen i ett inlägg som publicerades.
  const resting = recent.filter((p) => p.status === "published" || UPCOMING.includes(p.status));
  const proposed = recent.filter((p) => p.createdAt.getTime() >= t - PROPOSAL_REST_DAYS * DAY_MS).flatMap((p) => [p.listingId, ...p.options]);
  const known = await prisma.listing.findMany({
    where: { id: { in: [...new Set([...usedIds, ...resting.map((p) => p.listingId), ...proposed])] } },
    select: { id: true, kommun: true, gatuadress: true, stadsdel: true },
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
  const best = new Map<string, Candidate>();
  for (const listing of rows) {
    if (usedIds.has(listing.id) || listing.images.length < MIN_PHOTOS_CENTRAL) continue;
    const tier = tierOf(listing);
    if (listing.images.length < minPhotos(tier)) continue;
    const key = addressKey(listing);
    if (usedAddresses.has(key)) continue;
    const region = areaOf(listing);
    if (!region) continue;
    const shownAt = restingAreas.get(areaKey(listing)) ?? 0;
    const rest = shownAt ? 2 : proposedHouses.has(key) ? 1 : 0;
    const candidate = { listing, region, score: scoreOf(listing, t), tier, rest, shownAt };
    const seen = best.get(allDoors ? listing.id : key);
    if (!seen || candidate.score > seen.score) best.set(allDoors ? listing.id : key, candidate);
  }
  return ranked([...best.values()]);
}

/**
 * Det som inte vilar först, och av det som vilar det som visades längst sedan.
 * Sedan mest centrala. Inom en nivå de bästa först,
 * eller i slumpad ordning med `shuffle` – för "Föreslå nya", som ska ge något
 * annat än förra gången men fortfarande gå från innerstaden och utåt.
 */
export function ranked(list: Candidate[], { shuffle = false, random = Math.random } = {}): Candidate[] {
  const jitter = new Map(list.map((c) => [c, shuffle ? random() : 0]));
  return [...list].sort(
    (a, b) => a.rest - b.rest || a.shownAt - b.shownAt || a.tier - b.tier || (shuffle ? jitter.get(a)! - jitter.get(b)! : b.score - a.score),
  );
}

/**
 * Fördelar en rangordnad lista på `slots` inlägg med högst `perSlot`
 * alternativ var, **ett område högst en gång** – inom ett inlägg och mellan
 * dem. Platserna turas om i rangordning, så att båda får bra alternativ.
 * Områden i `takenAreas` hoppas över helt. Hellre färre alternativ än fem från
 * samma nybygge: "Föreslå nya" finns om det blir för tunt.
 *
 * Ett nyligen publicerat område (`rest` 2) blir aldrig alternativ 1, eftersom
 * alternativ 1 publiceras av sig självt. Det får stå längre ned och väljas
 * medvetet. Finns inget annat blir platsen tom – utom med `restingFirst`, för
 * ett inlägg som inte publiceras av sig självt (se `planToday()`).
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
  for (const c of list) {
    if (out.every((s) => s.length >= perSlot)) break;
    const area = areaKey(c.listing);
    if (taken.has(area)) continue;
    const open = out.filter((s) => s.length < perSlot && (restingFirst || c.rest < 2 || s.length > 0));
    if (open.length === 0) continue;
    // Den plats som har minst, och den tidigaste vid lika: 0, 1, 0, 1 …
    const slot = open.reduce((best, cur) => (cur.length < best.length ? cur : best));
    slot.push(c);
    taken.add(area);
  }
  return out;
}

/** Samma hus: samma gatuadress i samma kommun, oavsett trappuppgång. */
export const addressKey = (l: { kommun: string; gatuadress: string }) =>
  `${l.kommun}|${l.gatuadress.toLocaleLowerCase("sv").replace(/\s+/g, " ").replace(/\s*[a-z]$/, "").trim()}`;
