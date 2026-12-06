import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { ENDING_STATUS, passEndsAt, subscriptionStartsAt, type PlanUser } from "@/lib/plan";
import { sendOpsAlert, sendOwnerNotice } from "@/lib/notify";
import { formatDate, formatKr } from "@/lib/format";
import { localeOf, translatorFor } from "@/i18n/messages";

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

export async function createCheckoutUrl(
  user: PlanUser & { id: string; email: string; name: string; stripeCustomerId: string | null; locale?: string },
  key: PriceKey,
): Promise<string> {
  const def = priceDefs().find((p) => p.key === key);
  if (!def?.id) throw new Error("Priset är inte konfigurerat");
  const customer = await ensureCustomer(user);
  // Har användaren redan Pro till ett datum börjar prenumerationen dra pengar då,
  // inte nu. Se `subscriptionStartsAt()`.
  const startsAt = def.mode === "subscription" ? subscriptionStartsAt(user) : null;
  // En kassa i taget. En äldre som står öppen i en annan flik, eller efter ett
  // dubbelklick, stängs innan den nya skapas – annars går båda att betala.
  const open = await stripe().checkout.sessions.list({ customer, status: "open", limit: 20 });
  await Promise.all(open.data.map((s) => stripe().checkout.sessions.expire(s.id).catch(() => undefined)));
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
    // `proUntil` är Pro-tiden användaren hade innan. Den behövs om prenumerationen
    // avslutas före första dragningen (se `endOfDeleted()`).
    ...(startsAt
      ? {
          subscription_data: {
            trial_end: Math.floor(startsAt.getTime() / 1000),
            metadata: { [PRO_UNTIL]: user.planExpiresAt?.toISOString() ?? "" },
          },
        }
      : {}),
    // Stripe kallar tiden fram till första dragningen "N dagar gratis" och knappen
    // "Starta provperiod". Det går inte att byta ord på, men en rad vid knappen
    // säger att dagarna är den Pro man redan har.
    ...(startsAt
      ? { custom_text: { submit: { message: translatorFor(user.locale)("pro.checkoutDeferred", { date: formatDate(startsAt, localeOf(user.locale)) }) } } }
      : {}),
  });
  if (!session.url) throw new Error("Stripe gav ingen checkout-URL");
  return session.url;
}

/** Det tackmodalen på /pro visar om ett genomfört köp. */
export interface CompletedPurchase {
  priceKey: PriceKey;
  /**
   * Belopp i kronor, efter eventuell kampanjkod. För en prenumeration som börjar
   * senare är det priset, inte de 0 kr som drogs i kassan.
   */
  amount: number;
  /** När prenumerationen förnyas. Saknas för pass. */
  renewsAt: Date | null;
  /** Prenumerationen börjar dra pengar först då, när nuvarande Pro tar slut. */
  firstChargeAt: Date | null;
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
    // Vi lägger aldrig in provperioder i priserna, så `trialing` betyder att
    // prenumerationen väntar på att nuvarande Pro tar slut.
    const deferred = sub?.status === "trialing" && sub.trial_end ? new Date(sub.trial_end * 1000) : null;
    const unitAmount = sub?.items.data[0]?.price?.unit_amount;
    return {
      priceKey: def.key,
      amount: (deferred && unitAmount != null ? unitAmount : (session.amount_total ?? 0)) / 100,
      renewsAt: sub ? periodEnd(sub) : null,
      firstChargeAt: deferred,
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

/**
 * Kundportalen öppnad direkt på bekräftelsen av ett planbyte, i stället för på
 * översikten där man själv fick leta fram "Uppdatera abonnemang" och välja plan.
 *
 * Bara för en prenumeration som löper. En uppsagd ska först återupptas, och det
 * görs i den vanliga portalen. Går flödet inte att öppna (Stripe nekar, eller
 * planbyten är avstängda i portalens inställningar) blir det den vanliga portalen.
 */
export async function createPlanChangeUrl(customerId: string, sub: Stripe.Subscription, priceId: string | undefined): Promise<string> {
  const item = sub.items.data[0];
  if (!item || !priceId || isEnding(sub) || item.price.id === priceId) return createPortalUrl(customerId);
  try {
    const session = await stripe().billingPortal.sessions.create({
      customer: customerId,
      return_url: `${appUrl()}/pro`,
      flow_data: {
        type: "subscription_update_confirm",
        subscription_update_confirm: { subscription: sub.id, items: [{ id: item.id, price: priceId, quantity: 1 }] },
        after_completion: { type: "redirect", redirect: { return_url: `${appUrl()}/pro` } },
      },
    });
    return session.url;
  } catch (err) {
    console.error("[stripe] planbyte i portalen:", err);
    return createPortalUrl(customerId);
  }
}

// ---------- Spärrar mot dubbel betalning ----------
//
// Ingen ska betala två gånger för samma tid. Spärrarna ligger i lager:
//
// 1. Knapparna på /pro (`planButton()` i plan.ts) erbjuder bara köp som går ihop.
// 2. Checkout-routen frågar Stripe direkt innan en kassa skapas
//    (`liveSubscriptions()`). Databasen räcker inte: den uppdateras av webhooken,
//    som kan komma sekunder efter köpet.
// 3. En ny kassa stänger kundens äldre, öppna kassor (`createCheckoutUrl()`).
// 4. Uppstår ändå en andra prenumeration avslutar webhooken den, betalar tillbaka
//    och larmar (`stopDuplicate()`).

/** Statusar där en prenumeration fortfarande kan dra pengar. */
const LIVE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid"]);

/** Kundens prenumerationer som fortfarande kan dra pengar, läst direkt ur Stripe. */
export async function liveSubscriptions(customerId: string): Promise<Stripe.Subscription[]> {
  const list = await stripe().subscriptions.list({ customer: customerId, status: "all", limit: 20 });
  return list.data.filter((s) => LIVE_STATUSES.has(s.status));
}

/**
 * Avslutar kundens prenumerationer direkt, när kontot tas bort. Annars fortsätter
 * Stripe dra pengar för ett konto som inte längre finns. Kastar om det inte går,
 * så att kontot inte tas bort medan det fortfarande betalar.
 */
export async function cancelAllSubscriptions(customerId: string): Promise<void> {
  for (const sub of await liveSubscriptions(customerId)) await stripe().subscriptions.cancel(sub.id);
}

/** Uppsagd, men löper till periodens slut eller ett bestämt datum. */
export const isEnding = (s: Stripe.Subscription) => s.cancel_at_period_end || s.cancel_at != null;

/** Det som sparas i `stripeSubscriptionStatus`. Se `ENDING_STATUS`. */
function storedStatus(s: Stripe.Subscription): string {
  return LIVE_STATUSES.has(s.status) && isEnding(s) ? ENDING_STATUS : s.status;
}

/** Markeringen på en prenumeration som stoppats som dubblett. */
const DUPLICATE_FLAG = "duplicate";

/**
 * Avslutar en prenumeration som tecknats medan kunden redan hade en, och betalar
 * tillbaka det den dragit. Returnerar `null` om den inte är en dubblett.
 *
 * Den **äldsta** prenumerationen är den som gäller. Det gör beslutet detsamma
 * oavsett i vilken ordning händelserna kommer: två händelser som behandlas
 * samtidigt kan aldrig avsluta varandra.
 *
 * Dubbletten markeras i sin metadata innan den avslutas, så att händelserna den
 * själv ger upphov till (`updated`, `deleted`) inte rör användarens plan.
 */
async function stopDuplicate(sub: Stripe.Subscription, customerId: string, email: string): Promise<string | null> {
  const flagged = sub.metadata?.[DUPLICATE_FLAG] === "true";
  if (!flagged) {
    const older = (await liveSubscriptions(customerId)).filter(
      (s) => s.id !== sub.id && (s.created < sub.created || (s.created === sub.created && s.id < sub.id)),
    );
    if (!older.length) return null;
  }

  if (!flagged) {
    await stripe().subscriptions.update(sub.id, { metadata: { ...sub.metadata, [DUPLICATE_FLAG]: "true" } });
  }
  if (LIVE_STATUSES.has(sub.status) || sub.status === "incomplete") {
    await stripe().subscriptions.cancel(sub.id).catch((err) => console.error("[stripe] avsluta dubblett:", err));
  }
  const refunded = await refundInvoice(sub.latest_invoice);

  if (!flagged) {
    await sendOpsAlert({
      subject: "Dubbel prenumeration stoppad",
      lines: [
        `${email} fick en andra prenumeration (${sub.id}) medan en äldre fortfarande löpte.`,
        refunded > 0
          ? `Den nya är avslutad och ${refunded / 100} kr är återbetalt.`
          : "Den nya är avslutad. Ingen betalning att återbetala hittades ännu – den återbetalas när fakturan betalas.",
        "Kontrollera kunden i Stripe.",
      ],
    });
  }
  return `dubblett ${sub.id} stoppad för ${email}, återbetalt ${refunded / 100} kr`;
}

/** Betalar tillbaka allt som betalats på en faktura. Returnerar beloppet i öre. */
async function refundInvoice(ref: string | Stripe.Invoice | null): Promise<number> {
  const invoiceId = typeof ref === "string" ? ref : ref?.id;
  if (!invoiceId) return 0;
  let total = 0;
  const payments = await stripe().invoicePayments.list({ invoice: invoiceId, status: "paid" });
  for (const p of payments.data) {
    const pi = p.payment.payment_intent;
    const id = typeof pi === "string" ? pi : pi?.id;
    if (!id) continue;
    try {
      const refund = await stripe().refunds.create({ payment_intent: id, reason: "duplicate" });
      total += refund.amount;
    } catch (err) {
      // Redan återbetald, till exempel av en tidigare händelse för samma dubblett.
      console.error("[stripe] återbetala dubblett:", err);
    }
  }
  return total;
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

/** Metadata på en uppskjuten prenumeration: Pro-tiden användaren hade innan. */
const PRO_UNTIL = "proUntil";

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
 *
 * En prenumeration som avslutas **innan första dragningen** har inte gett någon
 * tid alls. Den tecknades med `trial_end` för att börja när nuvarande Pro tar
 * slut (`subscriptionStartsAt()`), och tiden fram till dess kommer från
 * provperioden, passet eller en admin. Användaren får tillbaka precis den tiden,
 * `proUntil` i metadatan, varken mer eller mindre:
 *
 * - Utan den tog en uppsägning dagen efter köpet bort en månad Pro som man
 *   redan hade.
 * - Men `trial_end` kan ligga **längre fram** än den tiden: Stripe kräver minst
 *   två dygn, så den som hade en dag kvar fick starten två dygn fram, och
 *   webhooken förlängde Pro dit. Att behålla det vid uppsägning gav ett dygn
 *   gratis per varv – teckna, säg upp, teckna igen, i all evighet.
 *
 * Har ett pass köpts under tiden räcker Pro längre än `trial_end`, och då ligger
 * passets tid kvar som vanligt. Saknas `proUntil` (tecknad före spärren) behålls
 * nuvarande tid.
 */
function endOfDeleted(sub: Stripe.Subscription, end: Date | null, current: Date | null): Date {
  const endedAt = sub.ended_at ? new Date(sub.ended_at * 1000) : new Date();
  if (sub.trial_end && endedAt.getTime() <= sub.trial_end * 1000) {
    const passBought = current && current.getTime() > sub.trial_end * 1000 + 60_000;
    const before = sub.metadata?.[PRO_UNTIL] ? new Date(sub.metadata[PRO_UNTIL]) : null;
    const kept = passBought || !before || Number.isNaN(before.getTime()) ? current : before;
    return kept && kept > endedAt ? kept : endedAt;
  }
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
 *
 * Händelsen bokförs **innan** den hanteras, så att två samtidiga leveranser av
 * samma händelse inte båda hanteras – den andra krockar på id:t. Men går
 * hanteringen fel tas bokföringen bort igen. Förut låg den kvar: webhooken svarade
 * 500, Stripe försökte igen, och omförsöket avfärdades som "redan hanterad". Ett
 * köp som föll på en tillfällig databastimeout gav då aldrig Pro.
 */
export async function applyStripeEvent(event: Stripe.Event): Promise<string> {
  try {
    await prisma.stripeEvent.create({ data: { id: event.id, type: event.type } });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return `redan hanterad: ${event.type}`;
    throw err;
  }
  try {
    return await handleStripeEvent(event);
  } catch (err) {
    await prisma.stripeEvent.delete({ where: { id: event.id } }).catch(() => undefined);
    throw err;
  }
}

/** Statusar som sparas för en prenumeration som fortfarande gäller. */
const STORED_LIVE = new Set([...LIVE_STATUSES, ENDING_STATUS]);

/**
 * Mail till ägaren om ett köp. Bara vid kassan: förnyelser och planbyten i
 * kundportalen ger inget mail, annars kommer ett varje månad per prenumerant.
 */
async function purchaseNotice(session: Stripe.Checkout.Session, email: string, priceKey: string, detail: string) {
  const key = priceDefs().find((p) => p.key === priceKey)?.key;
  const title = key ? translatorFor("sv")(`pro.prices.${key}.title`) : priceKey;
  const amount = session.amount_total != null ? session.amount_total / 100 : null;
  const paid = amount == null ? "–" : session.currency === "sek" ? formatKr(amount) : `${amount} ${session.currency?.toUpperCase() ?? ""}`;
  await sendOwnerNotice(`Pro-köp: ${title} – ${email}`, [`${email} har köpt Pro (${title}).`, `Betalt nu: ${paid}.`, detail]);
}

async function handleStripeEvent(event: Stripe.Event): Promise<string> {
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
        const expires = passEndsAt(user, months);
        // `stripePriceId` lämnas orört: den säger vilken prenumeration användaren
        // har, och ett pass ovanpå en uppsagd prenumeration ska inte sudda ut den.
        await prisma.user.update({
          where: { id: user.id },
          data: { plan: "pro", planSource: "stripe", planExpiresAt: expires, stripeCustomerId: customerId ?? user.stripeCustomerId },
        });
        await purchaseNotice(session, user.email, def?.key ?? "pass", `Pro till ${formatDate(expires)}.`);
        return `pass ${months} mån till ${user.email}`;
      }
      // Prenumeration: detaljerna kommer i customer.subscription.*; spara kund-id redan nu
      if (customerId && !user.stripeCustomerId) await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: customerId } });
      const subId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      const trialEnd = subId ? await stripe().subscriptions.retrieve(subId).then((s) => s.trial_end, () => null) : null;
      await purchaseNotice(
        session,
        user.email,
        session.metadata?.priceKey ?? "monthly",
        trialEnd ? `Första dragningen ${formatDate(new Date(trialEnd * 1000))}, när nuvarande Pro tar slut.` : "Dras från i dag.",
      );
      return `checkout (prenumeration) för ${user.email}`;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      // Stripe lovar inte att händelserna kommer i ordning. Vid ett omedelbart
      // avbrott kommer `updated` och `deleted` nästan samtidigt, och kom `updated`
      // sist återställdes Pro till periodens slut. Prenumerationen läses därför
      // som den är **nu**, och händelsen säger bara att något har ändrats.
      const sub = await stripe().subscriptions.retrieve(event.data.object.id);
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const user = await userForCustomer(customerId);
      if (!user) return `subscription: okänd kund ${customerId}`;
      // En dubblett får aldrig röra planen: den avslutas och betalas tillbaka.
      if (sub.metadata?.[DUPLICATE_FLAG] === "true") return `dubblett ignorerad: ${sub.id}`;
      const ended = sub.status === "canceled" || sub.status === "incomplete_expired";
      // En sen händelse om en gammal, avslutad prenumeration får inte skriva över
      // den som gäller nu.
      if (ended && user.stripeSubscriptionId && user.stripeSubscriptionId !== sub.id && STORED_LIVE.has(user.stripeSubscriptionStatus ?? "")) {
        return `gammal prenumeration ignorerad: ${sub.id}`;
      }
      if (event.type === "customer.subscription.created") {
        const stopped = await stopDuplicate(sub, customerId, user.email);
        if (stopped) return stopped;
      }
      const activeStatuses = new Set(["active", "trialing", "past_due"]);
      const end = periodEnd(sub);
      const deleted = ended;
      const isActive = activeStatuses.has(sub.status) && !deleted;
      // Har användaren ett pass som räcker längre än prenumerationsperioden är det
      // passet som gäller – den tiden är redan betald. En prenumeration som inte är
      // betald (`incomplete`, `unpaid`) förlänger ingenting.
      const expires = deleted ? endOfDeleted(sub, end, user.planExpiresAt) : isActive ? laterOf(user.planExpiresAt, end) : user.planExpiresAt;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          stripeSubscriptionId: sub.id,
          stripeSubscriptionStatus: deleted ? "canceled" : storedStatus(sub),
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
      // Fakturan kan bli betald efter att dubbletten upptäckts, eller komma före
      // `customer.subscription.created`. Båda fallen fångas här.
      const stopped = await stopDuplicate(sub, customerId, user.email);
      if (stopped) return stopped;
      await prisma.user.update({
        where: { id: user.id },
        // Samma sak vid förnyelse: ett pass ovanpå prenumerationen ska ligga kvar.
        data: { plan: "pro", planSource: "stripe", planExpiresAt: laterOf(user.planExpiresAt, periodEnd(sub)), stripeSubscriptionStatus: storedStatus(sub) },
      });
      return `förnyelse för ${user.email}`;
    }
    default:
      return `ignorerad: ${event.type}`;
  }
}
