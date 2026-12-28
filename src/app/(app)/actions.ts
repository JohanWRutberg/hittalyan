"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { parseFilters } from "@/lib/filters";
import { getCurrentMarket } from "@/lib/market-context";
import { auth } from "@/lib/auth";
import { runPoll } from "@/lib/poll";
import { hasPro } from "@/lib/plan";
import { PUBLIC_TAG } from "@/lib/shared-cache";
import { cancelAllSubscriptions, stripeConfigured } from "@/lib/stripe";
import { proposeManual, replanToday, reviewPath } from "@/lib/instagram/posts";
import { MARKET_LABEL } from "@/lib/instagram/schedule";
import { MARKETS, type Market } from "@/lib/markets";

export type ActionState = { error?: string; ok?: boolean; summary?: string } | undefined;

// ---------- Bevakningar ----------

async function requirePro(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!hasPro(user)) redirect("/pro?status=required");
  return user;
}

export async function saveWatch(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSession();
  await requirePro(session.user.id);
  const id = String(formData.get("id") ?? "") || null;
  const name = String(formData.get("name") ?? "").trim();
  const t = await getTranslations("errors");
  if (!name) return { error: t("watchName") };

  const f = parseFilters(formData);
  const data = {
    name,
    kommuner: f.kommuner,
    stadsdelar: f.stadsdelar,
    uteslutKommuner: !!f.uteslutKommuner,
    uteslutStadsdelar: !!f.uteslutStadsdelar,
    adress: f.adress ?? null,
    minRum: f.minRum ?? null,
    maxRum: f.maxRum ?? null,
    minYta: f.minYta ?? null,
    maxYta: f.maxYta ?? null,
    minHyra: f.minHyra ?? null,
    maxHyra: f.maxHyra ?? null,
    minVaning: f.minVaning ?? null,
    maxVaning: f.maxVaning ?? null,
    balkong: f.balkong ? true : null,
    hiss: f.hiss ? true : null,
    nyproduktion: f.nyproduktion ? true : null,
    inkluderaUngdom: !!f.inkluderaUngdom,
    inkluderaStudent: !!f.inkluderaStudent,
    inkluderaSenior: !!f.inkluderaSenior,
    inkluderaKorttid: !!f.inkluderaKorttid,
    notifyEmail: formData.get("notifyEmail") === "on",
    notifyPush: formData.get("notifyPush") === "on",
  };

  if (id) {
    // Bevakningen behåller sin förmedling: den fortsätter notifiera även om
    // användaren bytt kö sedan den skapades.
    const existing = await prisma.watch.findFirst({ where: { id, userId: session.user.id } });
    if (!existing) return { error: t("watchNotFound") };
    await prisma.watch.update({ where: { id }, data });
  } else {
    await prisma.watch.create({ data: { ...data, userId: session.user.id, market: await getCurrentMarket() } });
  }
  revalidatePath("/bevakningar");
  redirect("/bevakningar");
}

export async function toggleWatch(id: string, enabled: boolean) {
  const session = await requireSession();
  if (enabled) await requirePro(session.user.id);
  await prisma.watch.updateMany({ where: { id, userId: session.user.id }, data: { enabled } });
  revalidatePath("/bevakningar");
}

export async function deleteWatch(id: string) {
  const session = await requireSession();
  await prisma.watch.deleteMany({ where: { id, userId: session.user.id } });
  revalidatePath("/bevakningar");
}

// ---------- Konto ----------

/**
 * Registreringsdatum i den kö användaren står i just nu. Datumet sparas per
 * förmedling, så det finns kvar om man byter kö och sedan byter tillbaka.
 */
export async function updateQueueDate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSession();
  const market = await getCurrentMarket();
  const raw = String(formData.get("queueRegisteredAt") ?? "").trim();
  const parsed = z.string().date().safeParse(raw);
  const date = raw ? (parsed.success ? new Date(raw + "T00:00:00Z") : null) : null;
  const t = await getTranslations("errors");
  if (raw && !date) return { error: t("dateFormat") };
  if (date && date > new Date()) return { error: t("dateFuture") };

  const where = { userId_market: { userId: session.user.id, market } };
  if (date) {
    await prisma.userQueue.upsert({
      where,
      create: { userId: session.user.id, market, registeredAt: date },
      update: { registeredAt: date },
    });
  } else {
    await prisma.userQueue.deleteMany({ where: { userId: session.user.id, market } });
  }
  // Inte /lagenheter: det hade tömt de sparade svaren för alla utloggade
  // (public-cache.ts). Next slänger ändå webbläsarens sparade sidor.
  revalidatePath("/konto");
  return { ok: true };
}

export async function updateName(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSession();
  const name = String(formData.get("name") ?? "").trim();
  const t = await getTranslations("errors");
  if (!name) return { error: t("nameMissing") };
  await prisma.user.update({ where: { id: session.user.id }, data: { name } });
  revalidatePath("/konto");
  return { ok: true };
}

// ---------- Admin ----------

async function requireAdmin() {
  const session = await requireSession();
  if (session.user.role !== "admin") redirect("/lagenheter");
  return session;
}

export async function adminSetRole(userId: string, role: "user" | "admin") {
  const session = await requireAdmin();
  if (userId === session.user.id) return;
  await auth.api.setRole({ headers: await headers(), body: { userId, role } });
  revalidatePath("/admin");
}

export async function adminBan(userId: string, reason: string) {
  const session = await requireAdmin();
  if (userId === session.user.id) return;
  await auth.api.banUser({ headers: await headers(), body: { userId, banReason: reason || "Suspended by admin" } });
  revalidatePath("/admin");
}

export async function adminUnban(userId: string) {
  await requireAdmin();
  await auth.api.unbanUser({ headers: await headers(), body: { userId } });
  revalidatePath("/admin");
}

export async function adminDeleteUser(userId: string) {
  const session = await requireAdmin();
  if (userId === session.user.id) return;
  // Prenumerationen avslutas först: ett borttaget konto ska inte fortsätta betala.
  // Återbetalning av innevarande period är ett eget beslut och görs i Stripe.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { stripeCustomerId: true } });
  if (user?.stripeCustomerId && stripeConfigured()) await cancelAllSubscriptions(user.stripeCustomerId);
  await auth.api.removeUser({ headers: await headers(), body: { userId } });
  revalidatePath("/admin");
}

export async function adminSetPlan(userId: string, plan: "free" | "pro", months: number | null) {
  await requireAdmin();
  const planExpiresAt = plan === "pro" && months ? new Date(Date.now() + months * 30 * 86_400_000) : null;
  await prisma.user.update({ where: { id: userId }, data: { plan, planSource: "admin", planExpiresAt } });
  revalidatePath("/admin");
}

/**
 * Ett Instagramförslag utöver schemat: fem alternativ i en kö, eller en
 * bestämd annons från annonssidan. Skickar vidare till granskningssidan.
 */
export async function adminProposeInstagram(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const given = String(form.get("market") ?? "");
  const market = (MARKETS as readonly string[]).includes(given) ? (given as Market) : undefined;
  const listingId = String(form.get("listingId") ?? "") || undefined;
  if (!market && !listingId) return { error: "Ingen kö vald." };
  const post = await proposeManual({ market, listingId });
  if (!post) {
    const t = await getTranslations("admin.instagram");
    return { error: listingId ? t("notEligible") : t("noneInMarket", { market: MARKET_LABEL[market!] }) };
  }
  revalidatePath("/admin");
  redirect(reviewPath(post));
}

/** Nya alternativ för dagens Instagramplatser som inte gått ut, och ett nytt mail. */
export async function adminReplanInstagram(): Promise<ActionState> {
  await requireAdmin();
  const t = await getTranslations("admin.instagram");
  const r = await replanToday();
  revalidatePath("/admin");
  if (r.status !== "replanned") return { error: t(r.status === "none" ? "replanNone" : "replanUnchanged") };
  return r.mailed
    ? { ok: true, summary: t("replanned", { count: r.count }) }
    : { error: t("replanNoMail", { count: r.count, error: r.mailError ?? "" }) };
}

export async function adminRunPoll(): Promise<ActionState> {
  await requireAdmin();
  try {
    // Manuell körning: alla köer oavsett takt, och en stoppad avaktivering godkänns.
    const r = await runPoll({ force: true });
    revalidatePath("/lagenheter", "layout");
    updateTag(PUBLIC_TAG);
    const t = await getTranslations("admin");
    return { ok: true, summary: t("summary", { total: r.total, new: r.newCount, notified: r.notified, failed: r.notifyFailed }) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
