import Stripe from "stripe";
import { prisma } from "@/lib/prisma";

/**
 * Stripe: prenumeration (månad/år) eller engångspass (3 månader).
 * Priserna skapas i Stripe Dashboard och pekas ut via env.
 */

export type PriceKey = "monthly" | "yearly" | "pass";

export interface PriceDef {
  key: PriceKey;
  id: string | undefined;
  mode: "subscription" | "payment";
  /** Titel, period och beskrivning översätts via pro.prices.<key> i ordlistan */
  amountLabel: string;
  /** Giltighet i månader för engångspass */
  passMonths?: number;
}

export function priceDefs(): PriceDef[] {
  return [
    { key: "monthly", id: process.env.STRIPE_PRICE_MONTHLY, mode: "subscription", amountLabel: process.env.PRICE_LABEL_MONTHLY ?? "49 kr" },
    { key: "pass", id: process.env.STRIPE_PRICE_PASS, mode: "payment", amountLabel: process.env.PRICE_LABEL_PASS ?? "99 kr", passMonths: 3 },
    { key: "yearly", id: process.env.STRIPE_PRICE_YEARLY, mode: "subscription", amountLabel: process.env.PRICE_LABEL_YEARLY ?? "299 kr" },
  ];
}

export const stripeConfigured = () => !!process.env.STRIPE_SECRET_KEY;

let client: Stripe | null = null;
export function stripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error("STRIPE_SECRET_KEY saknas");
  return (client ??= new Stripe(process.env.STRIPE_SECRET_KEY));
}

const appUrl = () => process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/** Hämtar eller skapar Stripe-kund för användaren. */
export async function ensureCustomer(user: { id: string; email: string; name: string; stripeCustomerId: string | null }): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe().customers.create({ email: user.email, name: user.name, metadata: { userId: user.id } });
  await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

export async function createCheckoutUrl(user: { id: string; email: string; name: string; stripeCustomerId: string | null; locale?: string }, key: PriceKey): Promise<string> {
  const def = priceDefs().find((p) => p.key === key);
  if (!def?.id) throw new Error("Priset är inte konfigurerat");
  const customer = await ensureCustomer(user);
  const session = await stripe().checkout.sessions.create({
    mode: def.mode,
    customer,
    client_reference_id: user.id,
    line_items: [{ price: def.id, quantity: 1 }],
    // Stripe fyller i `{CHECKOUT_SESSION_ID}` själv. Med den kan /pro visa vad som
    // köptes direkt, utan att vänta på webhooken (se `completedPurchase`).
    success_url: `${appUrl()}/pro?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl()}/pro?status=cancel`,
    locale: user.locale === "en" ? "en" : "sv",
    allow_promotion_codes: true,
    metadata: { userId: user.id, priceKey: key },
    ...(def.mode === "payment" ? { invoice_creation: { enabled: true } } : {}),
  });
  if (!session.url) throw new Error("Stripe gav ingen checkout-URL");
  return session.url;
}

/** Det tackmodalen på /pro visar om ett genomfört köp. */
export interface CompletedPurchase {
  priceKey: PriceKey;
  /** Betalt belopp i kronor, efter eventuell kampanjkod. */
  amount: number;
  /** När prenumerationen förnyas. Saknas för pass. */
  renewsAt: Date | null;
  passMonths: number | null;
}

/**
 * Läser ett genomfört köp direkt hos Stripe, för tacket när användaren kommer
 * tillbaka från kassan.
 *
 * Webhooken är det som ger Pro, men den kan komma några sekunder efter att
 * användaren redan står på /pro. Att läsa sessionen här gör att tacket alltid
 * kan säga vad som köptes. Den **ändrar ingenting** i databasen: det hade gett
 * två vägar som båda förlänger ett pass, och bara webhooken är idempotent.
 *
 * Session-id:t kommer från adressen och går alltså att byta ut. Därför måste
 * sessionen tillhöra användarens egen Stripe-kund, annars visas ingenting.
 */
export async function completedPurchase(sessionId: string, customerId: string | null): Promise<CompletedPurchase | null> {
  if (!customerId || !sessionId.startsWith("cs_") || !stripeConfigured()) return null;
  try {
    const session = await stripe().checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
    const owner = typeof session.customer === "string" ? session.customer : session.customer?.id;
    if (owner !== customerId || session.status !== "complete") return null;
    const def = priceDefs().find((p) => p.key === session.metadata?.priceKey);
    if (!def) return null;
    const sub = session.subscription && typeof session.subscription !== "string" ? session.subscription : null;
    return {
      priceKey: def.key,
      amount: (session.amount_total ?? 0) / 100,
      renewsAt: sub ? periodEnd(sub) : null,
      passMonths: def.passMonths ?? null,
    };
  } catch (err) {
    // Tacket är en bonus. Går Stripe inte att nå visas den vanliga raden i stället.
    console.error("[stripe] läsa köp:", err);
    return null;
  }
}

export async function createPortalUrl(customerId: string): Promise<string> {
  const session = await stripe().billingPortal.sessions.create({ customer: customerId, return_url: `${appUrl()}/pro` });
  return session.url;
}

// ---------- Webhook ----------

function periodEnd(sub: Stripe.Subscription): Date | null {
  // Från API-version 2025-03 ligger current_period_end på prenumerationsraden.
  const item = sub.items?.data?.[0] as { current_period_end?: number } | undefined;
  const legacy = (sub as unknown as { current_period_end?: number }).current_period_end;
  const ts = item?.current_period_end ?? legacy;
  return ts ? new Date(ts * 1000) : null;
}

/**
 * Det senaste av två slutdatum. Betald tid får **aldrig** kortas av en händelse
 * som egentligen bara handlar om något annat.
 *
 * Utan den skrev varje prenumerationshändelse `planExpiresAt` till periodens slut
 * rakt av, och då försvann tid som användaren redan betalat för: ett pass som
 * gällde till december nollades av en nytecknad månadsprenumeration i september,
 * och ett pass köpt ovanpå en löpande prenumeration raderades vid nästa förnyelse.
 */
function laterOf(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

/**
 * När Pro tar slut för en prenumeration som är avslutad.
 *
 * Sägs den upp i kundportalen avslutas den vid periodens slut, och då är
 * `ended_at` just det datumet. Men en prenumeration kan också avbrytas
 * **omedelbart** i Stripe, oftast tillsammans med en återbetalning, och då
 * ligger periodens slut kvar oförändrat. Förut räknades Pro till periodens
 * slut ändå – ett avbrutet och återbetalt köp gav en månad Pro gratis.
 *
 * Det som gäller är därför `ended_at`. Undantaget är tid som räcker längre än
 * prenumerationens period: den kommer från ett pass eller från en admin och är
 * betald eller given för sig.
 */
function endOfDeleted(sub: Stripe.Subscription, end: Date | null, current: Date | null): Date {
  const endedAt = sub.ended_at ? new Date(sub.ended_at * 1000) : new Date();
  // En minuts marginal: utan pass är `current` samma tidpunkt som `end`.
  const beyondPeriod = current && (!end || current.getTime() > end.getTime() + 60_000);
  return beyondPeriod && current > endedAt ? current : endedAt;
}

async function userForCustomer(customerId: string) {
  return prisma.user.findUnique({ where: { stripeCustomerId: customerId } });
}

/**
 * Tillämpar en Stripe-händelse på databasen. Idempotent: samma event-id hanteras en gång.
 * Returnerar en kort beskrivning för loggning.
 */
export async function applyStripeEvent(event: Stripe.Event): Promise<string> {
  const seen = await prisma.stripeEvent.findUnique({ where: { id: event.id } });
  if (seen) return `redan hanterad: ${event.type}`;
  await prisma.stripeEvent.create({ data: { id: event.id, type: event.type } });

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
      const userId = session.client_reference_id ?? session.metadata?.userId ?? null;
      const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : customerId ? await userForCustomer(customerId) : null;
      if (!user) return "checkout: ingen användare";
      if (session.mode === "payment") {
        const def = priceDefs().find((p) => p.key === session.metadata?.priceKey) ?? priceDefs().find((p) => p.mode === "payment");
        const months = def?.passMonths ?? 3;
        // Förläng från nuvarande slutdatum om Pro redan gäller, annars från nu
        const base = user.plan === "pro" && user.planExpiresAt && user.planExpiresAt > new Date() ? user.planExpiresAt : new Date();
        const expires = new Date(base);
        expires.setMonth(expires.getMonth() + months);
        await prisma.user.update({
          where: { id: user.id },
          data: { plan: "pro", planSource: "stripe", planExpiresAt: expires, stripeCustomerId: customerId ?? user.stripeCustomerId, stripePriceId: def?.id ?? null },
        });
        return `pass ${months} mån till ${user.email}`;
      }
      // Prenumeration: detaljerna kommer i customer.subscription.*; spara kund-id redan nu
      if (customerId && !user.stripeCustomerId) await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: customerId } });
      return `checkout (prenumeration) för ${user.email}`;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const user = await userForCustomer(customerId);
      if (!user) return `subscription: okänd kund ${customerId}`;
      const activeStatuses = new Set(["active", "trialing", "past_due"]);
      const end = periodEnd(sub);
      const deleted = event.type === "customer.subscription.deleted";
      const isActive = activeStatuses.has(sub.status) && !deleted;
      // Har användaren ett pass som räcker längre än prenumerationsperioden är det
      // passet som gäller – den tiden är redan betald.
      const expires = deleted ? endOfDeleted(sub, end, user.planExpiresAt) : laterOf(user.planExpiresAt, end);
      await prisma.user.update({
        where: { id: user.id },
        data: {
          stripeSubscriptionId: sub.id,
          stripeSubscriptionStatus: event.type === "customer.subscription.deleted" ? "canceled" : sub.status,
          stripePriceId: sub.items.data[0]?.price?.id ?? null,
          ...(isActive
            ? { plan: "pro", planSource: "stripe", planExpiresAt: expires }
            : // Uppsagd/avslutad: Pro gäller till slutdatumet, därefter free
              { plan: expires && expires > new Date() ? "pro" : "free", planSource: "stripe", planExpiresAt: expires }),
        },
      });
      return `${event.type} ${sub.status} för ${user.email}`;
    }
    case "invoice.paid": {
      // Förnyelse: uppdatera slutdatum via prenumerationen
      const invoice = event.data.object;
      const subRef = (invoice as unknown as { subscription?: string | { id: string } | null }).subscription
        ?? (invoice.parent?.subscription_details?.subscription as string | Stripe.Subscription | null | undefined);
      const subId = typeof subRef === "string" ? subRef : subRef?.id;
      if (!subId) return "invoice.paid utan prenumeration";
      const sub = await stripe().subscriptions.retrieve(subId);
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const user = await userForCustomer(customerId);
      if (!user) return "invoice.paid: okänd kund";
      await prisma.user.update({
        where: { id: user.id },
        // Samma sak vid förnyelse: ett pass ovanpå prenumerationen ska ligga kvar.
        data: { plan: "pro", planSource: "stripe", planExpiresAt: laterOf(user.planExpiresAt, periodEnd(sub)), stripeSubscriptionStatus: sub.status },
      });
      return `förnyelse för ${user.email}`;
    }
    default:
      return `ignorerad: ${event.type}`;
  }
}
