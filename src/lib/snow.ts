import { stockholmClock } from "@/lib/instagram/schedule";

/**
 * Julsnön på de öppna sidorna (components/snowfall.tsx). Säsongen avgörs på servern,
 * så att inget skickas till webbläsaren resten av året.
 */

/** Från 1 december till och med trettondagen, svensk tid. */
export function isSnowSeason(now = new Date()): boolean {
  const [, month, day] = stockholmClock(now).day.split("-").map(Number);
  return month === 12 || (month === 1 && day <= 6);
}
