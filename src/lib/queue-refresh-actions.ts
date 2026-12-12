"use server";

import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { fetchQueueDates } from "@/lib/sources/stockholm";
import { needsLiveRefresh } from "@/lib/chance";

export type QueueRefresh = { queueDates: string[]; queueDatesAt: string } | null;

/**
 * Färska kötider för en annons, när någon öppnar den hos oss. Bara Stockholm
 * publicerar dem, och bara inloggade ser bedömningen – utloggade ger därför inga
 * anrop alls.
 *
 * Returnerar null när det inte finns något nyare att visa: annonsen saknas, gäller
 * en annan kö, har gått ut, nyss hämtats, eller förmedlingens sida svarade inte.
 * Sidan står då kvar med det den har, och dess tidsstämpel.
 */
export async function refreshQueueDates(listingId: string): Promise<QueueRefresh> {
  if (!(await getSession())) return null;
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    select: { market: true, active: true, url: true, queueDates: true, queueDatesAt: true },
  });
  if (!listing || listing.market !== "stockholm" || !listing.active) return null;
  // Någon annan har nyss hämtat: de färska värdena ligger redan i databasen.
  if (listing.queueDatesAt && !needsLiveRefresh(listing.queueDatesAt)) {
    return { queueDates: listing.queueDates.map((d) => d.toISOString()), queueDatesAt: listing.queueDatesAt.toISOString() };
  }

  const queueDates = await fetchQueueDates(listing.url);
  if (!queueDates) return null;
  const queueDatesAt = new Date();
  await prisma.listing.update({ where: { id: listingId }, data: { queueDates, queueDatesAt } });
  return { queueDates: queueDates.map((d) => d.toISOString()), queueDatesAt: queueDatesAt.toISOString() };
}
