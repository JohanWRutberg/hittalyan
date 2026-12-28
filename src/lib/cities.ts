import { prisma } from "@/lib/prisma";
import { hoursAgo } from "@/lib/format";
import { PUBLIC_DELAY_HOURS } from "@/lib/listing-page";
import type { Market } from "@/lib/markets";
import { sharedCache } from "@/lib/shared-cache";

/**
 * Stadssidorna, `/hyresratter/<stad>`.
 *
 * Listan på /lagenheter väljer kö med en cookie, och en sökrobot har ingen: Google
 * ser bara Stockholm. De här sidorna har stadens namn i adressen, så att den som
 * söker på "lediga hyresrätter i Göteborg" har något att hitta.
 *
 * `kommun` är vad källorna kallar staden, `market` förmedlingen vars kö gäller där.
 * Namnen som visas ligger i ordlistorna under `city.names`.
 */
export const CITIES = {
  stockholm: { kommun: "Stockholm", market: "stockholm" },
  goteborg: { kommun: "Göteborg", market: "vast" },
  malmo: { kommun: "Malmö", market: "syd" },
  uppsala: { kommun: "Uppsala", market: "uppsala" },
} as const satisfies Record<string, { kommun: string; market: Market }>;

export type City = keyof typeof CITIES;
export const CITY_SLUGS = Object.keys(CITIES) as City[];
export const isCity = (s: string): s is City => Object.hasOwn(CITIES, s);
export const cityPath = (c: City) => `/hyresratter/${c}`;

/** Så många av de senaste annonserna visas. Resten finns i listan. */
const LATEST = 24;
/** Färre annonser än så ger en typisk hyra som mest säger något om slumpen. */
const MIN_FOR_MEDIAN = 5;
const TOP_AREAS = 12;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * Allt en stadssida visar. **Alla ser samma sida**, även inloggade, och därför gäller
 * fördröjningen för utloggade här för alla: den som vill ha annonserna direkt går till
 * listan. Det är också det som gör att svaret kan sparas och delas tills hämtningen förnyar
 * det (cache-refresh.ts), i stället för att räknas om vid varje besök av en robot.
 */
export const getCity = sharedCache(
  "city-v1",
  async (city: City) => {
    const where = {
      active: true,
      kommun: CITIES[city].kommun,
      firstSeenAt: { lte: hoursAgo(PUBLIC_DELAY_HOURS) },
      // Samma urval som listan utan filter: inga specialköer.
      ungdom: false,
      student: false,
      senior: false,
      korttid: false,
    };
    const [all, latest] = await Promise.all([
      prisma.listing.findMany({ where, select: { stadsdel: true, antalRum: true, hyra: true } }),
      prisma.listing.findMany({
        where,
        orderBy: [{ firstSeenAt: "desc" }, { id: "desc" }],
        take: LATEST,
        select: { id: true, market: true, gatuadress: true, stadsdel: true, antalRum: true, yta: true, hyra: true, images: true },
      }),
    ]);

    const rents = new Map<number, number[]>();
    // Källorna stavar olika ("Västra frölunda", "Västra Frölunda"): räknas som ett.
    const areas = new Map<string, { name: string; count: number }>();
    for (const l of all) {
      const key = l.stadsdel.toLocaleLowerCase("sv");
      if (key) areas.set(key, { name: areas.get(key)?.name ?? l.stadsdel, count: (areas.get(key)?.count ?? 0) + 1 });
      if (!l.hyra || !l.antalRum) continue;
      const rooms = Math.min(5, Math.floor(l.antalRum));
      rents.set(rooms, [...(rents.get(rooms) ?? []), l.hyra]);
    }
    return {
      total: all.length,
      rents: [...rents]
        .filter(([rooms, r]) => rooms > 0 && r.length >= MIN_FOR_MEDIAN)
        .sort(([a], [b]) => a - b)
        .map(([rooms, r]) => ({ rooms, median: median(r), count: r.length })),
      areas: [...areas.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "sv")).slice(0, TOP_AREAS),
      // Bara omslagsbilden: bildlistorna är det tyngsta en annons har.
      latest: latest.map(({ images, ...l }) => ({ ...l, image: images[0] ?? null })),
    };
  },
);
