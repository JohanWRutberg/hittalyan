import { isSnowSeason } from "@/lib/snow";
import { SnowLayer } from "@/components/snow-layer";

/** Fallande snö i december och över trettonhelgen. Läggs sist på en öppen sida. */
export function Snowfall() {
  return isSnowSeason() ? <SnowLayer /> : null;
}
