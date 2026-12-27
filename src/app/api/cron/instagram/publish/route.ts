import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { instagramTick } from "@/lib/instagram/posts";
import { INSTAGRAM_FEED_TAG } from "@/lib/public-cache";

export const dynamic = "force-dynamic";
/** Publiceringen hos Instagram tar 10–30 sekunder. */
export const maxDuration = 60;

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * Skapar dagens Instagramplatser om de inte finns (från kl. 7 svensk tid) och
 * publicerar den vars tid har kommit, om ingen redan publicerat eller stoppat
 * den. Anropas var 30:e minut av GitHub-jobbet (poll.yml) och en gång om
 * kvällen av Vercels cron som reserv. Oftast finns inget att göra.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const done = await instagramTick();
    // Ett nytt inlägg ska synas på /instagram direkt.
    revalidateTag(INSTAGRAM_FEED_TAG, { expire: 0 });
    return NextResponse.json({ ok: true, ...done });
  } catch (err) {
    console.error("[instagram] automatisk publicering:", err);
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
