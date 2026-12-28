import { CITY_SLUGS, getCity } from "@/lib/cities";
import { getLandingStats } from "@/lib/landing-stats";
import { getInstagramFeed, warmSnapshots } from "@/lib/public-cache";

/**
 * Förnyar det utloggade ser, direkt efter en hämtning (jobbet i poll.yml). Databasen är
 * då ändå vaken, och nästa besökare slipper väcka den.
 *
 * Det sker i **två anrop**: först töms svaren, sedan fylls de. Inom ett och samma anrop
 * hade de inte säkert räknats som tömda än.
 */

/**
 * Oftare än så förnyas inget, fast hämtningen går var 30:e minut. Utloggade ser ändå bara
 * annonser som är ett dygn gamla, och varje förnyelse läser alla annonser ur Neon, som
 * har ett tak även för datatrafiken (5 GB i månaden).
 */
const MIN_AGE_MS = 45 * 60_000;

export async function isRefreshDue() {
  return Date.now() - (await getLandingStats()).loadedAt >= MIN_AGE_MS;
}

export async function warmPublicCache() {
  await Promise.all([getLandingStats(), getInstagramFeed(), warmSnapshots(), ...CITY_SLUGS.map((c) => getCity(c))]);
}
