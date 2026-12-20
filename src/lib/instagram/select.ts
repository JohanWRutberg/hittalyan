import type { Listing } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DAY_MS } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import type { Market } from "@/lib/markets";
import { ALLOWED_KOMMUNER, areaOf, tierOf, type Region } from "./areas";

/** Instagram tar högst tio bilder i en karusell. En av dem är vår slutbild. */
export const MAX_PHOTOS = 9;
/** Färre bilder än så ger ett tunt inlägg. */
const MIN_PHOTOS = 4;
/** Annonsen ska gå att söka ett tag till när inlägget syns. */
const MIN_DAYS_LEFT = 2;
/** Äldre annonser än så är oftast redan bortvalda av alla som letar. */
const MAX_AGE_DAYS = 14;

export interface Candidate {
  listing: Listing;
  region: Region;
  score: number;
  /** Hur centralt lägenheten ligger, 0 = innerstaden (`tierOf()`). */
  tier: number;
}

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
   * Inlägg vars alternativ inte ska räknas som upptagna – det inlägg som får
   * nya alternativ, så att det inte tävlar med sig självt.
   */
  ignorePostId?: string;
  /**
   * Räkna inte andra öppna inläggs alternativ som upptagna. För ett förslag
   * på en bestämd annons: att den står som alternativ någon annanstans hindrar
   * inte, och dubbelpublicering stoppas ändå i `publishPost()`.
   */
  includeOpen?: boolean;
}

/** Inlägg som fortfarande kan publiceras. Deras alternativ är upptagna. */
const OPEN = ["pending", "publishing", "failed"];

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
 *   Förslag som gick ut utan att väljas får däremot komma tillbaka.
 *
 * Bara den bästa lägenheten per hus tas med, utom med `allDoors`: då finns
 * alla, för när någon valt en bestämd dörr duger den lika bra.
 */
export async function candidates(now = new Date(), opts: CandidateOptions = {}): Promise<Candidate[]> {
  const { market, allDoors = false, ignorePostId, includeOpen = false } = opts;
  const t = now.getTime();
  const [rows, published, open] = await Promise.all([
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
        yta: { gte: 25 },
        firstSeenAt: { lte: new Date(t - PUBLIC_DELAY_HOURS * 3_600_000), gte: new Date(t - MAX_AGE_DAYS * DAY_MS) },
        OR: [{ annonseradTill: null }, { annonseradTill: { gte: new Date(t + MIN_DAYS_LEFT * DAY_MS) } }],
      },
    }),
    prisma.instagramPost.findMany({ where: { status: "published" }, select: { listingId: true } }),
    includeOpen
      ? Promise.resolve([])
      : prisma.instagramPost.findMany({
          where: { status: { in: OPEN }, ...(ignorePostId ? { id: { not: ignorePostId } } : {}) },
          select: { listingId: true, options: true },
        }),
  ]);
  const usedIds = new Set([...published.map((p) => p.listingId), ...open.flatMap((p) => [p.listingId, ...p.options])]);
  // Husen räknas på adressen, så att en annan dörr i samma hus inte kommer tillbaka.
  const usedAddresses = new Set(
    (await prisma.listing.findMany({ where: { id: { in: [...usedIds] } }, select: { kommun: true, gatuadress: true } })).map(addressKey),
  );
  const best = new Map<string, Candidate>();
  for (const listing of rows) {
    if (usedIds.has(listing.id) || listing.images.length < MIN_PHOTOS) continue;
    const key = addressKey(listing);
    if (usedAddresses.has(key)) continue;
    const region = areaOf(listing);
    if (!region) continue;
    const candidate = { listing, region, score: scoreOf(listing, t), tier: tierOf(listing) };
    const seen = best.get(allDoors ? listing.id : key);
    if (!seen || candidate.score > seen.score) best.set(allDoors ? listing.id : key, candidate);
  }
  return ranked([...best.values()]);
}

/**
 * Mest centrala först. Inom en nivå de bästa först, eller i slumpad ordning
 * med `shuffle` – för "Föreslå nya", som ska ge något annat än förra gången
 * men fortfarande gå från innerstaden och utåt.
 */
export function ranked(list: Candidate[], { shuffle = false, random = Math.random } = {}): Candidate[] {
  const jitter = new Map(list.map((c) => [c, shuffle ? random() : 0]));
  return [...list].sort((a, b) => a.tier - b.tier || (shuffle ? jitter.get(a)! - jitter.get(b)! : b.score - a.score));
}

/** Samma hus: samma gatuadress i samma kommun, oavsett trappuppgång. */
export const addressKey = (l: { kommun: string; gatuadress: string }) =>
  `${l.kommun}|${l.gatuadress.toLocaleLowerCase("sv").replace(/\s+/g, " ").replace(/\s*[a-z]$/, "").trim()}`;
