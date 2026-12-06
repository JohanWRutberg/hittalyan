import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { hasLastingPro } from "@/lib/plan";
import { createCheckoutUrl, createPlanChangeUrl, isEnding, liveSubscriptions, priceDefs, stripeConfigured, type PriceKey } from "@/lib/stripe";

export async function POST(req: NextRequest) {
  const session = await getSession();
  // 303 genomgående: formuläret postar hit, och Nexts standard 307 hade skickat
  // vidare en POST till sidan i stället för att öppna den.
  if (!session) return NextResponse.redirect(new URL("/login", req.url), { status: 303 });
  if (!stripeConfigured()) return NextResponse.redirect(new URL("/pro?status=unconfigured", req.url), { status: 303 });
  const form = await req.formData();
  const key = String(form.get("price") ?? "") as PriceKey;
  if (!["monthly", "yearly", "pass"].includes(key)) return NextResponse.redirect(new URL("/pro?status=error", req.url), { status: 303 });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id } });
  // Pro utan slutdatum: knapparna är utslagna, men ett formulär går att posta ändå.
  if (hasLastingPro(user)) return NextResponse.redirect(new URL("/pro?status=included", req.url), { status: 303 });

  // Ingen ska betala två gånger för samma tid. Kontrollen görs mot Stripe och inte
  // mot databasen, som uppdateras av webhooken och kan ligga sekunder efter –
  // precis det fönster där ett dubbelklick eller en andra flik hinner igenom.
  // Fler spärrar finns i stripe.ts (se "Spärrar mot dubbel betalning").
  const def = priceDefs().find((p) => p.key === key);
  if (user.stripeCustomerId) {
    let live;
    try {
      live = await liveSubscriptions(user.stripeCustomerId);
    } catch (err) {
      // Går det inte att se om kunden redan betalar säljer vi ingenting.
      console.error("[stripe] kontroll av prenumerationer:", err);
      return NextResponse.redirect(new URL("/pro?status=error", req.url), { status: 303 });
    }

    // Finns en prenumeration ska man **byta** eller återuppta den, inte teckna en
    // till. Stripes kassa skapar annars en andra vid sidan av den första och båda
    // debiterar. Byten och återupptagning görs i kundportalen.
    if (def?.mode === "subscription" && live.length) {
      try {
        // Byte till en annan plan öppnas direkt på bekräftelsen; samma plan
        // (återuppta en uppsagd) i portalens översikt.
        return NextResponse.redirect(await createPlanChangeUrl(user.stripeCustomerId, live[0], def.id), { status: 303 });
      } catch (err) {
        console.error("[stripe] portal (planbyte):", err);
        return NextResponse.redirect(new URL("/pro?status=error", req.url), { status: 303 });
      }
    }

    // Ett pass medan en prenumeration förnyas: prenumerationen fortsätter dra
    // pengar under passets månader. Är den uppsagd går det bra – passet läggs
    // efter periodens slut.
    if (def?.mode === "payment" && live.some((s) => !isEnding(s))) {
      return NextResponse.redirect(new URL("/pro?status=subscribed", req.url), { status: 303 });
    }
  }

  try {
    const url = await createCheckoutUrl(user, key);
    return NextResponse.redirect(url, { status: 303 });
  } catch (err) {
    console.error("[stripe] checkout:", err);
    return NextResponse.redirect(new URL("/pro?status=error", req.url), { status: 303 });
  }
}
