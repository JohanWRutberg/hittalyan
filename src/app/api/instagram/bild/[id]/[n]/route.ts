import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { MARKETS, type Market } from "@/lib/markets";
import { BANNER_PNG } from "@/lib/instagram/banners.generated";
import { SLIDE_TYPE, fetchImage, renderPhoto } from "@/lib/instagram/slides";

export const dynamic = "force-dynamic";

/**
 * En bild i ett Instagraminlägg, gjord kvadratisk (`/api/instagram/bild/<inlägg>/<n>.jpg`).
 *
 * Instagram hämtar bilderna själv när inlägget publiceras, och förhandsvisningen
 * visar samma bilder. Routen tar bara bilder som redan står på ett inlägg – den
 * tar aldrig emot en adress utifrån, så den kan inte användas som öppen proxy.
 * Inlägg som är bortvalda eller för gamla ger 404.
 *
 * `?l=<annons>` ska vara inläggets valda lägenhet. Bilderna cachas ett dygn, och
 * en adress som gällde före ett byte av lägenhet ska inte ge den nya
 * lägenhetens bilder – eller den gamlas ur cachen. Den första bilden får köns
 * banderoll i övre vänstra hörnet när adressen har `&b=`; utan den är den ren.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/instagram/bild/[id]/[n]">) {
  const { id, n } = await ctx.params;
  const index = Number.parseInt(n, 10);
  const post = await prisma.instagramPost.findUnique({
    where: { id },
    select: { images: true, status: true, listingId: true },
  });
  const wanted = req.nextUrl.searchParams.get("l");
  const current = post && !["rejected", "expired"].includes(post.status) && (wanted === null || wanted === post.listingId);
  const source = current ? post.images[index] : undefined;
  if (!source || !/^\d+(\.jpg)?$/.test(n)) return new Response("Finns inte", { status: 404 });
  // Kön lägenheten kommer från, inte platsens: Stockholmsinläggen kan visa HomeQ.
  const market = post?.listingId.split(":")[0] as Market | undefined;
  // Banderollen bara när adressen ber om den (`&b=<version>`): första fotot
  // visas en gång till utan, som inläggets andra bild.
  const withBanner = index === 0 && req.nextUrl.searchParams.has("b");
  const banner = withBanner && market && MARKETS.includes(market) ? Buffer.from(BANNER_PNG[market], "base64") : undefined;
  try {
    const jpeg = await renderPhoto(await fetchImage(source), banner);
    return new Response(new Uint8Array(jpeg), {
      // s-maxage låter Vercels CDN spara bilden, inte bara webbläsaren. Då behöver
      // Instagram, som hämtar alla bilder på en gång, inte vänta på att varje foto
      // hämtas och renderas om, och kontrollen före publiceringen värmer upp dem.
      headers: { "Content-Type": SLIDE_TYPE, "Cache-Control": "public, max-age=86400, s-maxage=86400, immutable" },
    });
  } catch (err) {
    console.error("[instagram] bild:", (err as Error).message);
    return new Response("Bilden gick inte att hämta", { status: 502 });
  }
}
