import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { Listing } from "@/generated/prisma/client";
import { filtersToWhere, parseFilters } from "@/lib/filters";
import { hoursAgo } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import { marketInfo, type Market } from "@/lib/markets";

/**
 * Sparade svar för sidorna som ser likadana ut för alla utloggade.
 *
 * Neon somnar först efter fem minuter utan frågor, och kvoten räknar all tid den är
 * vaken. En enda besökare eller robot kostar därför minst fem minuter, hur liten frågan
 * än är. Utloggade ser ändå bara annonser som är ett dygn gamla, så de kan läsa samma
 * svar tills nästa hämtning.
 *
 * **Inloggade ska aldrig läsa härifrån**: de betalar för att se nytt direkt.
 */

const MINUTE_MS = 60_000;

/**
 * Perioderna byts tolv minuter över hel och halv timme. Då har hämtningen (:05 och :35,
 * ofta några minuter sen) nyss gått och databasen är oftast redan vaken.
 */
const OFFSET_MS = 12 * MINUTE_MS;

/**
 * Tidsperioden ligger i cachens nyckel. `revalidate` ensamt visar först det gamla svaret
 * och hämtar nytt i bakgrunden, så morgonens första besökare hade sett nattens lista.
 */
export const publicPeriod = (minutes = 30) => Math.floor((Date.now() - OFFSET_MS) / (minutes * MINUTE_MS));

/** Hur länge en enskild annons sparas, se getPublicListing(). */
const LISTING_MINUTES = 120;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Cachen sparar JSON, så datum kommer tillbaka som text. Tål även ett färskt svar. */
function reviveDates<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, v) => (typeof v === "string" && ISO_DATE.test(v) ? new Date(v) : v)) as T;
}

/** Det utloggade läget har inga filter: den vanliga kön, äldre än fördröjningen. */
function publicWhere(market: Market) {
  const base = filtersToWhere(parseFilters({}), market);
  const cutoff = hoursAgo(PUBLIC_DELAY_HOURS);
  return {
    visible: { AND: [base, { firstSeenAt: { lte: cutoff } }] },
    hidden: { AND: [base, { firstSeenAt: { gt: cutoff } }] },
  };
}

// Argumentet `period` används bara som nyckel, i alla funktioner nedan.
/* eslint-disable @typescript-eslint/no-unused-vars */

const loadOverview = unstable_cache(
  async (market: Market, period: number) => {
    const { visible, hidden } = publicWhere(market);
    const [total, hiddenCount, lastRun, mapRows] = await Promise.all([
      prisma.listing.count({ where: visible }),
      prisma.listing.count({ where: hidden }),
      prisma.pollRun.findFirst({ where: { ok: true, market }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
      prisma.listing.findMany({
        where: { ...visible, lat: { not: null }, lng: { not: null } },
        orderBy: [{ firstSeenAt: "desc" }, { id: "desc" }],
        take: 1500,
        select: {
          id: true, lat: true, lng: true, gatuadress: true, stadsdel: true, kommun: true,
          antalRum: true, yta: true, hyra: true, vaning: true, url: true, nyproduktion: true, firstSeenAt: true,
          kotidQ1: true, kotidQ3: true, kotidSnitt: true, sokande: true,
        },
      }),
    ]);
    return { total, hiddenCount, updatedAt: lastRun?.finishedAt ?? null, mapRows };
  },
  ["public-overview"],
  { revalidate: 3600 },
);

const loadPage = unstable_cache(
  async (market: Market, page: number, pageSize: number, period: number) =>
    prisma.listing.findMany({
      where: publicWhere(market).visible,
      orderBy: [{ firstSeenAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ["public-page"],
  { revalidate: 3600 },
);

const loadListing = unstable_cache(
  async (id: string, period: number) => prisma.listing.findUnique({ where: { id } }),
  ["public-listing"],
  { revalidate: LISTING_MINUTES * 60 },
);

/* eslint-enable @typescript-eslint/no-unused-vars */

/**
 * En sida av den utloggade listan. Svaret lever lika länge som köns egen takt: HomeQ
 * hämtas en gång i timmen och har det i särklass tyngsta svaret, och Vercel räknar
 * cachens skrivningar efter storlek.
 */
export async function getPublicListings(market: Market, page: number, pageSize: number) {
  const period = publicPeriod(marketInfo(market).pollEveryMinutes);
  const overview = reviveDates(await loadOverview(market, period));
  const pages = Math.max(1, Math.ceil(overview.total / pageSize));
  // En sida som inte finns får varken en databasfråga eller en egen rad i cachen.
  const listings = page > pages ? [] : reviveDates(await loadPage(market, page, pageSize, period));
  return { ...overview, pages, listings };
}

/**
 * En annons för en utloggad. Lever i två timmar: robotar går igenom hundratals
 * annonssidor, och var och en väcker databasen första gången. Priset är att en borttagen
 * annons kan stå kvar som ledig så länge.
 *
 * Fördröjningen avgörs **inte** här utan på sidan, ur `firstSeenAt`. Därför låses
 * annonsen upp på rätt klockslag även om svaret är sparat.
 */
export async function getPublicListing(id: string): Promise<Listing | null> {
  return reviveDates(await loadListing(id, publicPeriod(LISTING_MINUTES)));
}

/** Tömmer den sparade Instagramsidan. Anropas när ett inlägg gått ut. */
export const INSTAGRAM_FEED_TAG = "instagram-feed";

const loadFeed = unstable_cache(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (period: number) => {
    const posts = await prisma.instagramPost.findMany({
      where: { status: "published" },
      orderBy: { publishedAt: "desc" },
      take: 30,
      select: { id: true, listingId: true, images: true, publishedAt: true },
    });
    const listings = await prisma.listing.findMany({
      where: { id: { in: posts.map((p) => p.listingId) } },
      select: { id: true, active: true, antalRum: true, yta: true, hyra: true, stadsdel: true, kommun: true },
    });
    // Bara omslagsbilden visas.
    return { posts: posts.map(({ images, ...p }) => ({ ...p, image: images[0] })), listings };
  },
  ["instagram-feed"],
  { revalidate: 3600, tags: [INSTAGRAM_FEED_TAG] },
);

/**
 * Inläggen på /instagram, lika för alla. Ett nytt inlägg syns direkt trots cachen, via
 * `INSTAGRAM_FEED_TAG`: det är precis då besökarna kommer från Instagram.
 */
export const getInstagramFeed = async () => reviveDates(await loadFeed(publicPeriod()));
