import { unstable_cache } from "next/cache";

/** Tömmer allt som förnyas efter en hämtning (cache-refresh.ts). */
export const PUBLIC_TAG = "public-data";

/** Skyddsnät om ingen säger till: då visas det gamla medan nytt hämtas. */
const MAX_AGE_S = 86_400;

/**
 * `unstable_cache` med en nyckel som är densamma i hela appen.
 *
 * Next bygger nyckeln av funktionens **källkod** (`fn.toString()`), och samma funktion får
 * olika kod i varje sidas paket när bygget döper om variablerna. Utan det här fyllde
 * `/api/cron/cache` på svar som sidorna aldrig hittade, och varje sida frågade databasen
 * själv. Det märks inte i utvecklingsläge.
 *
 * Priset: cachen överlever en deploy, och nyckeln ändras inte när koden gör det. **Byt
 * version i namnet (`-v2`) när svaret får ett nytt innehåll.**
 */
export function sharedCache<A extends unknown[], R>(
  name: string,
  load: (...args: A) => Promise<R>,
  { revalidate = MAX_AGE_S, tags = [PUBLIC_TAG] }: { revalidate?: number; tags?: string[] } = {},
) {
  const stable = (...args: A) => load(...args);
  stable.toString = () => name;
  return unstable_cache(stable, [name], { revalidate, tags });
}
