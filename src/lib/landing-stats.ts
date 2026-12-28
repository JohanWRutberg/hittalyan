import { prisma } from "@/lib/prisma";
import type { Market } from "@/lib/markets";
import { sharedCache } from "@/lib/shared-cache";

/**
 * Startsidans siffror, lika för alla. De ändras bara när hämtningen gått, och sparas
 * därför tills den säger till (cache-refresh.ts). Förut räknades de om var tionde minut,
 * och eftersom Neon somnar först efter fem höll det databasen vaken halva tiden så länge
 * någon besökte sidan.
 */
export const getLandingStats = sharedCache(
  "landing-stats-v1",
  async () => {
    const loadedAt = Date.now();
    const [perMarket, lastRun] = await Promise.all([
      prisma.listing.groupBy({ by: ["market"], where: { active: true }, _count: { _all: true } }),
      prisma.pollRun.findFirst({ where: { ok: true }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
    ]);
    return {
      byMarket: Object.fromEntries(perMarket.map((r) => [r.market, r._count._all])) as Partial<Record<Market, number>>,
      total: perMarket.reduce((sum, r) => sum + r._count._all, 0),
      // Cachen sparar JSON, så datumet måste vara ett tal för att komma tillbaka helt.
      updatedAt: lastRun?.finishedAt?.getTime() ?? null,
      /** När svaren senast förnyades. Avgör om det är dags igen. */
      loadedAt,
    };
  },
);
