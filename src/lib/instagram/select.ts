import type { Listing } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DAY_MS } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import { ALLOWED_KOMMUNER, REGIONS, areaOf, type Region } from "./areas";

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
}

/**
 * Hur lockande annonsen är. Bilderna väger tyngst – det är dem man ser – och
 * nyproduktion, balkong och en vettig storlek gör resten. Boplats Väst lämnar
 * bara ut små bilder (608 px bred), som blir suddiga i ett inlägg.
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

/**
 * Annonser som får visas på Instagram, bäst först.
 *
 * - Bara godkända områden och aldrig utsatta områden (`areaOf()`).
 * - Inga special­köer: ungdom, student, senior och korttid är fel lägenheter
 *   att göra reklam med, eftersom de flesta som ser inlägget inte kan söka dem.
 * - Äldre än `PUBLIC_DELAY_HOURS`, så att den som klickar sig fram utan konto
 *   faktiskt ser annonsen på sajten. Ett yngre inlägg hade gått runt
 *   fördröjningen för utloggade.
 * - Minst två dagar kvar att söka, för de köer som har en sista dag.
 * - Aldrig en annons som redan föreslagits, oavsett om den publicerades.
 *
 * Bara den bästa lägenheten per hus tas med, utom med `allDoors`: då finns
 * alla, för när någon valt en bestämd dörr duger den lika bra.
 */
export async function candidates(now = new Date(), { allDoors = false } = {}): Promise<Candidate[]> {
  const t = now.getTime();
  const [rows, used] = await Promise.all([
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
        yta: { gte: 25 },
        firstSeenAt: { lte: new Date(t - PUBLIC_DELAY_HOURS * 3_600_000), gte: new Date(t - MAX_AGE_DAYS * DAY_MS) },
        OR: [{ annonseradTill: null }, { annonseradTill: { gte: new Date(t + MIN_DAYS_LEFT * DAY_MS) } }],
      },
    }),
    prisma.instagramPost.findMany({ select: { listingId: true } }),
  ]);
  const usedIds = new Set(used.map((u) => u.listingId));
  // Förmedlingarna lägger ofta ut tio likadana lägenheter i samma hus. Ett hus
  // som redan visats ska inte komma tillbaka dagen efter med en annan dörr.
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
    const candidate = { listing, region, score: scoreOf(listing, t) };
    const seen = best.get(allDoors ? listing.id : key);
    if (!seen || candidate.score > seen.score) best.set(allDoors ? listing.id : key, candidate);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

/** Samma hus: samma gatuadress i samma kommun, oavsett trappuppgång. */
const addressKey = (l: { kommun: string; gatuadress: string }) =>
  `${l.kommun}|${l.gatuadress.toLocaleLowerCase("sv").replace(/\s+/g, " ").replace(/\s*[a-z]$/, "").trim()}`;

/**
 * Dagens annons. Regionerna turas om: den region som väntat längst på ett
 * inlägg går först, så att flödet inte bara blir Stockholm. Saknar den
 * kandidater går turen vidare.
 */
export async function pickListing(now = new Date()): Promise<Candidate | null> {
  const [all, recent] = await Promise.all([
    candidates(now),
    prisma.instagramPost.findMany({
      where: { status: { in: ["pending", "publishing", "published"] } },
      orderBy: { createdAt: "desc" },
      select: { region: true, createdAt: true },
      take: 50,
    }),
  ]);
  if (all.length === 0) return null;
  const lastPost = new Map<string, number>();
  for (const r of recent) if (!lastPost.has(r.region)) lastPost.set(r.region, r.createdAt.getTime());
  const order = [...REGIONS].sort((a, b) => (lastPost.get(a) ?? 0) - (lastPost.get(b) ?? 0));
  for (const region of order) {
    const best = all.find((c) => c.region === region);
    if (best) return best;
  }
  return all[0];
}
