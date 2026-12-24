import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { Market } from "@/lib/markets";

const FRESH_MS = 10 * 60_000;

/** Perioden är med som argument, alltså i nyckeln, och används inte i frågan. */
const load = unstable_cache(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (period: number) => {
    const [perMarket, lastRun] = await Promise.all([
      prisma.listing.groupBy({ by: ["market"], where: { active: true }, _count: { _all: true } }),
      prisma.pollRun.findFirst({ where: { ok: true }, orderBy: { startedAt: "desc" }, select: { finishedAt: true } }),
    ]);
    return {
      byMarket: Object.fromEntries(perMarket.map((r) => [r.market, r._count._all])) as Partial<Record<Market, number>>,
      total: perMarket.reduce((sum, r) => sum + r._count._all, 0),
      // Cachen sparar JSON, så datumet måste vara ett tal för att komma tillbaka helt.
      updatedAt: lastRun?.finishedAt?.getTime() ?? null,
    };
  },
  ["landing-stats"],
  { revalidate: FRESH_MS / 1000 },
);

/**
 * Startsidans siffror, lika för alla och högst tio minuter gamla. De ändras bara när
 * pollningen gått, men räknades förut om vid varje besök.
 *
 * Tidsperioden ligger i nyckeln med flit: `revalidate` ensamt visar först det gamla
 * svaret och hämtar nytt i bakgrunden, så den första besökaren på morgonen hade sett
 * nattens "uppdaterat"-tid.
 */
export const getLandingStats = () => load(Math.floor(Date.now() / FRESH_MS));
