import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { isRefreshDue, warmPublicCache } from "@/lib/cache-refresh";
import { PUBLIC_TAG } from "@/lib/shared-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * Förnyar de sparade svaren för utloggade (cache-refresh.ts). Anropas av poll.yml efter
 * hämtningen: `?steg=tom` tömmer om det är dags, och `?steg=fyll` hämtar nytt.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (req.nextUrl.searchParams.get("steg") === "fyll") {
    await warmPublicCache();
    return NextResponse.json({ ok: true });
  }
  const due = await isRefreshDue();
  if (due) revalidateTag(PUBLIC_TAG, { expire: 0 });
  return NextResponse.json({ ok: true, tomd: due });
}
