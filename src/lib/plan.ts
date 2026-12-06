import type { User } from "@/generated/prisma/client";

export type PlanUser = Pick<User, "plan" | "planExpiresAt" | "planSource" | "role" | "stripeSubscriptionStatus">;

export const TRIAL_DAYS = Math.max(0, Number(process.env.TRIAL_DAYS ?? 14) || 0);

/** Har användaren Pro just nu? Admin har alltid Pro. */
export function hasPro(u: PlanUser, now = new Date()): boolean {
  if (u.role === "admin") return true;
  if (u.plan !== "pro") return false;
  return u.planExpiresAt == null || u.planExpiresAt > now;
}

/**
 * Pro utan slutdatum: admin, eller Pro som en admin gett tills vidare. Det finns
 * ingenting att köpa – ett köp hade betalat för tid som redan är given.
 */
export function hasLastingPro(u: PlanUser, now = new Date()): boolean {
  return u.role === "admin" || (hasPro(u, now) && u.planExpiresAt == null);
}

export type PlanLabelKey = "admin" | "free" | "trial" | "pro";
export type PlanDetailKey = "admin" | "lapsed" | "free" | "trial" | "starts" | "renewing" | "ending" | "until" | "indefinite";

/** Rå plandata utan text; etiketterna översätts via pro.plan.* i ordlistan. */
export interface PlanState {
  active: boolean;
  labelKey: PlanLabelKey;
  detailKey: PlanDetailKey;
  expiresAt: Date | null;
  source: string | null;
  daysLeft: number | null;
  renewing: boolean;
  /** Uppsagd till periodens slut. Kan återupptas i kundportalen. */
  ending: boolean;
}

/**
 * Har användaren en prenumeration som löper och förnyas?
 *
 * Regeln står **en** gång: både chansen att teckna en ny (checkout-routen) och
 * knapptexten på /pro hänger på den, och två kopior hade förr eller senare glidit
 * isär – då tecknas en andra prenumeration vid sidan av den första och båda
 * debiterar.
 */
export function isRenewing(u: Pick<PlanUser, "planSource" | "stripeSubscriptionStatus">): boolean {
  return u.planSource === "stripe" && (u.stripeSubscriptionStatus === "active" || u.stripeSubscriptionStatus === "trialing");
}

/**
 * Status som webhooken sparar för en prenumeration som är uppsagd men fortfarande
 * löper till periodens slut. Stripe säger själv `active` om den, och då stod det
 * "Förnyas automatiskt" hos den som just sagt upp.
 */
export const ENDING_STATUS = "canceling";

/**
 * Stripe godtar bara en provperiod som slutar minst 48 timmar fram. En timmes
 * marginal för tiden mellan att kassan skapas och att den skickas.
 */
const MIN_DEFER_MS = 49 * 3_600_000;


/**
 * När en ny prenumeration ska börja dra pengar, om inte direkt.
 *
 * Den som redan har Pro med ett slutdatum – provperiod, pass eller tid från en
 * admin – ska inte betala för samma dagar två gånger. Förut började
 * prenumerationen när kassan var klar: den som uppgraderade dag 3 av provperioden
 * förlorade elva gratisdagar, och den som hade ett pass till mars betalade
 * månadsavgift ovanpå det.
 *
 * Prenumerationen tecknas därför direkt men börjar dras när nuvarande Pro tar
 * slut. Kassan gör det med `trial_end`, och Stripe kallar perioden fram till dess
 * för provperiod. Det går inte att byta ord på, så /pro förklarar det i stället.
 *
 * Med mindre än två dygn kvar flyttas starten till två dygn fram, eftersom Stripe
 * inte godtar något kortare. Det ger ett par gratisdagar i stället för ett par
 * dagar betalda två gånger.
 *
 * `null` betyder att prenumerationen börjar direkt: utan Pro, eller med Pro utan
 * slutdatum. Med en prenumeration som redan finns går köpknappen till
 * kundportalen och inte hit (se checkout-routen).
 */
export function subscriptionStartsAt(u: PlanUser, now = new Date()): Date | null {
  if (u.role === "admin" || !u.planExpiresAt || !hasPro(u, now) || isRenewing(u)) return null;
  const earliest = now.getTime() + MIN_DEFER_MS;
  return u.planExpiresAt.getTime() > earliest ? u.planExpiresAt : new Date(earliest);
}

/**
 * När Pro tar slut om användaren köper ett pass nu. Passet läggs efter nuvarande
 * Pro om den gäller, annars räknas det från i dag.
 *
 * Webhooken sätter slutdatumet med den här, och /pro visar samma datum under
 * passknappen. Två uträkningar hade kunnat lova ett datum och ge ett annat.
 */
export function passEndsAt(u: Pick<PlanUser, "plan" | "planExpiresAt">, months: number, now = new Date()): Date {
  const base = u.plan === "pro" && u.planExpiresAt && u.planExpiresAt > now ? u.planExpiresAt : now;
  const expires = new Date(base);
  expires.setMonth(expires.getMonth() + months);
  return expires;
}

export function planState(u: PlanUser, now = new Date()): PlanState {
  const active = hasPro(u, now);
  const expiresAt = u.planExpiresAt ?? null;
  const daysLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 86_400_000)) : null;
  const renewing = isRenewing(u);
  const ending = u.planSource === "stripe" && u.stripeSubscriptionStatus === ENDING_STATUS;
  const base = { renewing: false, ending: false };

  if (u.role === "admin") return { ...base, active: true, labelKey: "admin", detailKey: "admin", expiresAt: null, source: "admin", daysLeft: null };
  if (!active) {
    const lapsed = u.plan === "pro" && expiresAt && expiresAt <= now;
    return { ...base, active: false, labelKey: "free", detailKey: lapsed ? "lapsed" : "free", expiresAt, source: u.planSource, daysLeft: null };
  }
  if (u.planSource === "trial") return { ...base, active: true, labelKey: "trial", detailKey: "trial", expiresAt, source: "trial", daysLeft };
  // `trialing` är en prenumeration som väntar på att tidigare Pro tar slut (se
  // `subscriptionStartsAt()`). Inget har dragits, så det är ingen förnyelse än.
  if (renewing) {
    const detailKey = u.stripeSubscriptionStatus === "trialing" ? "starts" : "renewing";
    return { ...base, active: true, labelKey: "pro", detailKey, expiresAt, source: "stripe", daysLeft, renewing: true };
  }
  if (ending) return { ...base, active: true, labelKey: "pro", detailKey: "ending", expiresAt, source: "stripe", daysLeft, ending: true };
  return { ...base, active: true, labelKey: "pro", detailKey: expiresAt ? "until" : "indefinite", expiresAt, source: u.planSource, daysLeft };
}

export interface PlanInfo extends PlanState {
  label: string;
  detail: string;
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Sätter översatt etikett och förklaring på plandatan. */
export function describePlan(state: PlanState, t: Translate, formatDate: (d: Date) => string): PlanInfo {
  const values: Record<string, string | number> = {};
  if (state.expiresAt) values.date = formatDate(state.expiresAt);
  if (state.daysLeft != null) values.days = state.daysLeft;
  return {
    ...state,
    label: t(`plan.label.${state.labelKey}`),
    detail: t(`plan.detail.${state.detailKey}`, values),
  };
}

/** Det knappvalet behöver veta om ett pris. Formen matchar `PriceDef` i stripe.ts. */
export interface PlanPrice {
  id: string | undefined;
  mode: "subscription" | "payment";
}

export type PlanButtonKey = "choose" | "renew" | "upgrade" | "extend" | "switch" | "resume" | "current" | "included";

/**
 * Vad köpknappen ska heta, utifrån vad den faktiskt gör för just den här
 * användaren och just det priset. Etiketterna översätts via `pro.button.*`.
 *
 * Förut stod det "Förläng" på alla tre korten så fort man hade Pro – även för en
 * admin, som har Pro för alltid och alltså inte har någonting att förlänga.
 *
 * Ordningen går från det mest bestämda fallet till det minst.
 */
export function planButton(state: PlanState, price: PlanPrice, currentPriceId: string | null): { key: PlanButtonKey; disabled: boolean } {
  // Administratörer har alltid Pro, utan slutdatum. Det finns ingenting att köpa,
  // och en knapp som tar betalt för det man redan har hör inte hemma där.
  //
  // Kontrollen går på `labelKey`, inte på `source`: en **vanlig** användare som
  // fått Pro tilldelad av en admin har också `source === "admin"`, men hennes Pro
  // tar slut ett datum, och hon ska kunna förlänga det som vem som helst.
  if (state.labelKey === "admin") return { key: "included", disabled: true };

  // Pro tills vidare, utan slutdatum (given av en admin). Samma sak: allt ingår.
  if (state.active && state.expiresAt == null) return { key: "included", disabled: true };

  // Utan Pro: "Förnya" om man haft det förut, annars ett vanligt val.
  if (!state.active) return { key: state.detailKey === "lapsed" ? "renew" : "choose", disabled: false };

  // Provperioden tar slut av sig själv – det här är steget till en riktig plan.
  if (state.source === "trial") return { key: "upgrade", disabled: false };

  // Löpande prenumeration. Den man redan betalar för går inte att köpa igen, och
  // den andra tecknas inte heller – ett planbyte görs i kundportalen, dit knappen
  // leder (se checkout-routen). Ett pass går inte heller: prenumerationen fortsätter
  // dra pengar under passets månader, så samma tid hade betalats två gånger.
  if (state.renewing) {
    if (price.mode === "payment") return { key: "included", disabled: true };
    if (price.id && price.id === currentPriceId) return { key: "current", disabled: true };
    return { key: "switch", disabled: false };
  }

  // Uppsagd till periodens slut. En ny prenumeration hade dragit pengar för dagar
  // som redan är betalda – den gamla återupptas i stället, i kundportalen. Ett pass
  // går bra: det läggs efter periodens slut.
  if (state.ending) {
    if (price.mode === "payment") return { key: "extend", disabled: false };
    return { key: price.id && price.id === currentPriceId ? "resume" : "switch", disabled: false };
  }

  // Aktiv Pro som inte förnyas, alltså ett pass. Ett nytt pass lägger sin tid
  // ovanpå den som är kvar (se `applyPass` i stripe.ts), så där stämmer "Förläng".
  return { key: price.mode === "payment" ? "extend" : "choose", disabled: false };
}

export const PRICE_KEYS = ["monthly", "pass", "yearly"] as const;
