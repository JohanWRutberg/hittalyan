import { gunzipSync, gzipSync } from "node:zlib";
import { prisma } from "@/lib/prisma";
import type { Listing } from "@/generated/prisma/client";
import { filtersToWhere, parseFilters } from "@/lib/filters";
import { hoursAgo } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import { MARKETS, marketInfo, type Market } from "@/lib/markets";
import { PUBLIC_TAG, sharedCache } from "@/lib/shared-cache";

/**
 * Sparade svar för sidorna som ser likadana ut för alla utloggade.
 *
 * Neon somnar först efter fem minuter utan frågor, och kvoten räknar all tid den är
 * vaken. En enda besökare eller robot kostar därför minst fem minuter, hur liten frågan
 * än är. Målet är att utloggade besök **aldrig** väcker databasen:
 *
 * - Varje förmedling har **ett** sparat svar (`loadSnapshot`) med alla aktiva annonser.
 *   Listan, annonssidorna och sajtkartan läser ur det. Första versionen sparade varje
 *   annons för sig, och en robot som gick igenom sajtkartan höll databasen vaken dygnet
 *   runt.
 * - Svaren lever tills hämtningen säger till (`PUBLIC_TAG`, se cache-refresh.ts), inte en
 *   viss tid. Då fylls de på medan databasen ändå är vaken.
 *
 * **Inloggade ska aldrig läsa härifrån**: de betalar för att se nytt direkt.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Cachen sparar JSON, så datum kommer tillbaka som text. */
const parse = <T>(json: string): T =>
  JSON.parse(json, (_key, v) => (typeof v === "string" && ISO_DATE.test(v) ? new Date(v) : v)) as T;

/** Tål även ett färskt svar, där datumen fortfarande är datum. */
const reviveDates = <T>(value: T): T => parse<T>(JSON.stringify(value));

/** Tidsperioden i cachens nyckel, för det som inte förnyas av hämtningen. */
const periodOf = (minutes: number) => Math.floor(Date.now() / (minutes * 60_000));

/** Det utloggade läget har inga filter: den vanliga kön. Fördröjningen läggs på för sig. */
const publicWhere = (market: Market) => filtersToWhere(parseFilters({}), market);

const NEWEST_FIRST = [{ firstSeenAt: "desc" as const }, { id: "desc" as const }];

/** Så många nålar kartan får högst. */
const MAX_POINTS = 1500;

// ---------------------------------------------------------------- Förmedlingarna

interface Snapshot {
  loadedAt: Date;
  updatedAt: Date | null;
  /** Alla aktiva annonser, nyast först. Även de som är låsta för utloggade. */
  rows: Listing[];
  /** De som hör till den vanliga kön, alltså inte ungdom, student och liknande. */
  publicIds: string[];
}

/**
 * Packas med gzip: Vercel räknar cachen i enheter om 8 kB, både när den skrivs och läses,
 * och en kö väger flera hundra kilobyte opackad.
 */
const loadSnapshot = sharedCache(
  "public-snapshot-v1",
  async (market: Market): Promise<string> => {
    const loadedAt = new Date();
    const [rows, open, lastRun] = await Promise.all([
      prisma.listing.findMany({ where: { market, active: true }, orderBy: NEWEST_FIRST }),
      prisma.listing.findMany({ where: publicWhere(market), select: { id: true } }),
      prisma.pollRun.findFirst({ where: { ok: true, market }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
    ]);
    const snapshot: Snapshot = { loadedAt, updatedAt: lastRun?.finishedAt ?? null, rows, publicIds: open.map((l) => l.id) };
    return gzipSync(JSON.stringify(snapshot)).toString("base64");
  },
);

/** Senast uppackade svar per kö, så att samma svar inte packas upp vid varje besök. */
const unpacked = new Map<Market, { packed: string; snapshot: Snapshot }>();

async function getSnapshot(market: Market): Promise<Snapshot> {
  const packed = await loadSnapshot(market);
  const last = unpacked.get(market);
  if (last?.packed === packed) return last.snapshot;
  const snapshot = parse<Snapshot>(gunzipSync(Buffer.from(packed, "base64")).toString());
  unpacked.set(market, { packed, snapshot });
  return snapshot;
}

/**
 * Köer med ett samlat svar. **Inte HomeQ**: sextusen annonser är för tungt att läsa för
 * en enda sida. Dit når bara den som själv valt kön, för robotar har ingen cookie och
 * sajtkartan tar inte upp den. HomeQ sparas i stället sida för sida.
 */
export const SNAPSHOT_MARKETS = MARKETS.filter((m) => marketInfo(m).coverage === "region");
const hasSnapshot = (market: Market) => SNAPSHOT_MARKETS.includes(market);

/** Annonserna sajtkartan listar: aktiva och äldre än fördröjningen. */
export async function getSitemapListings(): Promise<Pick<Listing, "id" | "firstSeenAt">[]> {
  const cutoff = hoursAgo(PUBLIC_DELAY_HOURS);
  const snapshots = await Promise.all(SNAPSHOT_MARKETS.map(getSnapshot));
  return snapshots.flatMap((s) => s.rows.filter((l) => l.firstSeenAt <= cutoff));
}

// ------------------------------------------------------------------------- HomeQ

// Argumentet `period` används bara som nyckel.
/* eslint-disable @typescript-eslint/no-unused-vars */
const loadOverview = sharedCache(
  "public-overview-v1",
  async (market: Market, period: number) => {
    const base = publicWhere(market);
    const cutoff = hoursAgo(PUBLIC_DELAY_HOURS);
    const visible = { AND: [base, { firstSeenAt: { lte: cutoff } }] };
    const [total, hiddenCount, lastRun, mapRows] = await Promise.all([
      prisma.listing.count({ where: visible }),
      prisma.listing.count({ where: { AND: [base, { firstSeenAt: { gt: cutoff } }] } }),
      prisma.pollRun.findFirst({ where: { ok: true, market }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
      prisma.listing.findMany({
        where: { ...visible, lat: { not: null }, lng: { not: null } },
        orderBy: NEWEST_FIRST,
        take: MAX_POINTS,
        select: {
          id: true, lat: true, lng: true, gatuadress: true, stadsdel: true, kommun: true,
          antalRum: true, yta: true, hyra: true, vaning: true, url: true, nyproduktion: true, firstSeenAt: true,
          kotidQ1: true, kotidQ3: true, kotidSnitt: true, sokande: true,
        },
      }),
    ]);
    return { total, hiddenCount, updatedAt: lastRun?.finishedAt ?? null, mapRows };
  },
  { revalidate: 7200, tags: [] },
);

const loadPage = sharedCache(
  "public-page-v1",
  async (market: Market, page: number, pageSize: number, period: number) =>
    prisma.listing.findMany({
      where: { AND: [publicWhere(market), { firstSeenAt: { lte: hoursAgo(PUBLIC_DELAY_HOURS) } }] },
      orderBy: NEWEST_FIRST,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  { revalidate: 7200, tags: [] },
);

const loadListing = sharedCache(
  "public-listing-v1",
  async (id: string, period: number) => prisma.listing.findUnique({ where: { id } }),
  { tags: [] },
);
/* eslint-enable @typescript-eslint/no-unused-vars */

// ----------------------------------------------------------------------- Sidorna

/** En sida av den utloggade listan, med kartans nålar och antalet dolda. */
export async function getPublicListings(market: Market, page: number, pageSize: number) {
  if (hasSnapshot(market)) {
    const { rows, publicIds, updatedAt } = await getSnapshot(market);
    const open = new Set(publicIds);
    const cutoff = hoursAgo(PUBLIC_DELAY_HOURS);
    const all = rows.filter((l) => open.has(l.id));
    // Fördröjningen räknas nu och inte när svaret sparades: annonser låses upp i tid.
    const visible = all.filter((l) => l.firstSeenAt <= cutoff);
    return {
      total: visible.length,
      hiddenCount: all.length - visible.length,
      updatedAt,
      mapRows: visible.filter((l) => l.lat != null && l.lng != null).slice(0, MAX_POINTS),
      pages: Math.max(1, Math.ceil(visible.length / pageSize)),
      listings: visible.slice((page - 1) * pageSize, page * pageSize),
    };
  }
  const period = periodOf(marketInfo(market).pollEveryMinutes);
  const overview = reviveDates(await loadOverview(market, period));
  const pages = Math.max(1, Math.ceil(overview.total / pageSize));
  // En sida som inte finns får varken en databasfråga eller en egen rad i cachen.
  const listings = page > pages ? [] : reviveDates(await loadPage(market, page, pageSize, period));
  return { ...overview, pages, listings };
}

/**
 * En annons för en utloggad. Fördröjningen avgörs **inte** här utan på sidan, ur
 * `firstSeenAt`.
 *
 * Finns annonsen inte i köns svar är den borttagen, påhittad eller nyare än svaret. Då
 * hämtas den för sig och sparas ett dygn: robotar kommer tillbaka till borttagna annonser
 * länge, och de ändras inte.
 */
export async function getPublicListing(id: string): Promise<Listing | null> {
  const market = SNAPSHOT_MARKETS.find((m) => id.startsWith(`${m}:`));
  if (!market) return reviveDates(await loadListing(id, periodOf(120)));
  const snapshot = await getSnapshot(market);
  const found = snapshot.rows.find((l) => l.id === id);
  if (found) return found;
  const single = reviveDates(await loadListing(id, periodOf(1440)));
  // Det egna svaret kan vara från när annonsen var ny. Fanns den före köns svar men står
  // inte där har den tagits bort sedan dess.
  if (single?.active && single.firstSeenAt < snapshot.loadedAt) return { ...single, active: false };
  return single;
}

/** Tömmer den sparade Instagramsidan. Anropas när ett inlägg gått ut. */
export const INSTAGRAM_FEED_TAG = "instagram-feed";

const loadFeed = sharedCache(
  "instagram-feed-v1",
  async () => {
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
  { tags: [INSTAGRAM_FEED_TAG, PUBLIC_TAG] },
);

/**
 * Inläggen på /instagram, lika för alla. Ett nytt inlägg syns direkt trots cachen, via
 * `INSTAGRAM_FEED_TAG`: det är precis då besökarna kommer från Instagram.
 */
export const getInstagramFeed = async () => reviveDates(await loadFeed());

/** Fyller köernas svar. Se cache-refresh.ts. */
export const warmSnapshots = () => Promise.all(SNAPSHOT_MARKETS.map(getSnapshot));
