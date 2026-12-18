import { NextResponse, type NextRequest } from "next/server";
import { proposeDailyPost } from "@/lib/instagram/posts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * Dagens förslag till Instagram. Väljer en annons och mailar en förhandsvisning
 * till kontaktadressen; publiceringen sker först när någon klickar Publicera
 * på granskningssidan. Anropas av Vercels cron en gång om dagen (vercel.json).
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await proposeDailyPost()) });
  } catch (err) {
    console.error("[instagram] förslag:", err);
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
