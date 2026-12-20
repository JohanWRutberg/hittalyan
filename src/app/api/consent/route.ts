import { NextResponse, type NextRequest } from "next/server";
import { CONSENT_KEY, CONSENT_MAX_AGE, isConsent } from "@/lib/consent";

/**
 * Sparar svaret i cookierutan som en cookie satt av servern (se `src/lib/consent.ts`
 * om varför det inte räcker att skriptet sätter den).
 *
 * Bara JSON från den egna sajten tas emot. En annan sajt kan inte skicka JSON hit
 * utan att webbläsaren först frågar om lov, och ett vanligt formulär kan inte
 * skicka JSON – så ingen utomstående kan säga ja åt en besökare.
 */
export async function POST(req: NextRequest) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new NextResponse(null, { status: 403 });
  if (!req.headers.get("content-type")?.startsWith("application/json")) return new NextResponse(null, { status: 415 });

  const body = (await req.json().catch(() => null)) as { value?: unknown } | null;
  const value = body?.value;
  if (!isConsent(value)) return new NextResponse(null, { status: 400 });

  const res = new NextResponse(null, { status: 204 });
  res.cookies.set(CONSENT_KEY, value, {
    path: "/",
    maxAge: CONSENT_MAX_AGE,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
