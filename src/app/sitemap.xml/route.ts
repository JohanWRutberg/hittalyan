import { prisma } from "@/lib/prisma";
import { CITY_SLUGS, cityPath } from "@/lib/cities";
import { hoursAgo } from "@/lib/format";
import { listingPath, PUBLIC_DELAY_HOURS } from "@/lib/listing-page";

/**
 * Sajtkartan för sökmotorer: de öppna sidorna och förmedlingarnas aktiva annonser.
 *
 * - Bara annonser äldre än fördröjningen för utloggade. Annars hade kartan varit en
 *   väg runt den.
 * - **Inte HomeQ.** Sextusen kortlivade sidor som robotar ska rita om hade ätit av
 *   Vercels kvot för CPU-tid. De går fortfarande att hitta via listan.
 * - En egen route i stället för `sitemap.ts`: den hade ritats vid bygget, som då
 *   krävt en databas. Här sparar Vercels CDN svaret ett dygn.
 */
export const dynamic = "force-dynamic";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const PAGES = ["/", "/lagenheter", ...CITY_SLUGS.map(cityPath), "/om-oss", "/instagram", "/ansvarsfriskrivning"];

export async function GET() {
  const listings = await prisma.listing.findMany({
    where: { active: true, market: { not: "homeq" }, firstSeenAt: { lte: hoursAgo(PUBLIC_DELAY_HOURS) } },
    select: { id: true, firstSeenAt: true },
    orderBy: { firstSeenAt: "desc" },
  });
  const urls = [
    ...PAGES.map((p) => `<url><loc>${appUrl}${p}</loc></url>`),
    // listingPath() kodar id:t, så inget i adressen behöver kodas för XML.
    ...listings.map((l) => `<url><loc>${appUrl}${listingPath(l.id)}</loc><lastmod>${l.firstSeenAt.toISOString()}</lastmod></url>`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600, s-maxage=86400" },
  });
}
