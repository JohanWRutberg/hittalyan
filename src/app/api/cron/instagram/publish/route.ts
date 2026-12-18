import { NextResponse, type NextRequest } from "next/server";
import { autoPublishDue } from "@/lib/instagram/posts";

export const dynamic = "force-dynamic";
/** Publiceringen hos Instagram tar 10–30 sekunder. */
export const maxDuration = 60;

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * Publicerar dagens Instagramförslag om ingen tagit ställning till det före
 * kl. 17 svensk tid. Anropas var 30:e minut av GitHub-jobbet (poll.yml) och en
 * gång om dagen av Vercels cron som reserv; före kl. 17 gör anropet ingenting.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await autoPublishDue()) });
  } catch (err) {
    console.error("[instagram] automatisk publicering:", err);
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
