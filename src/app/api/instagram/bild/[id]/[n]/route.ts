import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { SLIDE_TYPE, fetchImage, renderPhoto } from "@/lib/instagram/slides";

export const dynamic = "force-dynamic";

/**
 * En bild i ett Instagraminlägg, gjord kvadratisk (`/api/instagram/bild/<inlägg>/<n>.jpg`).
 *
 * Instagram hämtar bilderna själv när inlägget publiceras, och förhandsvisningen
 * visar samma bilder. Routen tar bara bilder som redan står på ett inlägg – den
 * tar aldrig emot en adress utifrån, så den kan inte användas som öppen proxy.
 * Inlägg som är bortvalda eller för gamla ger 404.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/instagram/bild/[id]/[n]">) {
  const { id, n } = await ctx.params;
  const index = Number.parseInt(n, 10);
  const post = await prisma.instagramPost.findUnique({ where: { id }, select: { images: true, status: true } });
  const source = post && !["rejected", "expired"].includes(post.status) ? post.images[index] : undefined;
  if (!source || !/^\d+(\.jpg)?$/.test(n)) return new Response("Finns inte", { status: 404 });
  try {
    const jpeg = await renderPhoto(await fetchImage(source));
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
