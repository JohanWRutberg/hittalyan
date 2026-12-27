import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { instagramTick } from "@/lib/instagram/posts";
import { INSTAGRAM_FEED_TAG } from "@/lib/public-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * Dagens förslag till Instagram: skapar dagens platser enligt schemat, med fem
 * alternativ var, och mailar dem till kontaktadressen (från kl. 7 svensk tid).
 * Gör samma sak som `/api/cron/instagram/publish` – båda anropar
 * `instagramTick()` – men anropas av Vercels cron en gång om morgonen, som
 * reserv för GitHub-jobbet.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const done = await instagramTick();
    // Ett nytt inlägg ska synas på /instagram direkt.
    revalidateTag(INSTAGRAM_FEED_TAG, { expire: 0 });
    return NextResponse.json({ ok: true, ...done });
  } catch (err) {
    console.error("[instagram] förslag:", err);
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
