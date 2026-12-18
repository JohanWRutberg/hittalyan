import { randomBytes, timingSafeEqual } from "node:crypto";
import type { InstagramPost } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { sendOwnerMail, sendOwnerNotice } from "@/lib/notify";
import { captionOf, headlineOf } from "./caption";
import { publishCarousel } from "./graph";
import { MAX_PHOTOS, candidates, pickListing, type Candidate } from "./select";
import type { Region } from "./areas";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/** Ett förslag som ingen tagit ställning till gäller i knappt ett dygn. */
const PENDING_HOURS = 20;
/** Förslag som tagits fram för hand får ligga kvar längre, men inte för evigt. */
const MANUAL_PENDING_DAYS = 3;
/**
 * Dagens förslag publiceras av sig självt från den här timmen (svensk tid), om
 * ägaren inte publicerat, bytt eller stoppat det före dess.
 */
export const AUTO_PUBLISH_HOUR = 17;

/** Datum och timme i Sverige. Servern kör i UTC, och sommartiden flyttar timmen. */
function stockholmClock(d: Date) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Stockholm",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}

/** Dagens förslag publiceras automatiskt i kväll, om ingen hinner före. */
export function autoPublishesToday(p: Pick<InstagramPost, "status" | "manual" | "createdAt">, now = new Date()): boolean {
  return p.status === "pending" && !p.manual && stockholmClock(p.createdAt).day === stockholmClock(now).day;
}

/** Sidan där förslaget granskas och publiceras. Länken i mailet går hit. */
export const reviewPath = (p: Pick<InstagramPost, "id" | "token">) =>
  `/instagram/${p.id}?t=${encodeURIComponent(p.token)}`;
export const reviewUrl = (p: Pick<InstagramPost, "id" | "token">) => `${appUrl}${reviewPath(p)}`;

/**
 * Bilderna i den ordning Instagram ska visa dem: annonsens foton, gjorda
 * kvadratiska av vår egen route, och sist slutbilden.
 */
export function slideUrls(p: Pick<InstagramPost, "id" | "images">): string[] {
  return [...p.images.map((_, i) => `${appUrl}/api/instagram/bild/${p.id}/${i}.jpg`), `${appUrl}/instagram/slutbild.jpg`];
}

/** Godkännandelänken fungerar utan inloggning, så nyckeln jämförs i konstant tid. */
export function tokenMatches(post: Pick<InstagramPost, "token">, given: string | null | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(post.token);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Sparar ett förslag. Utan kandidat väljs dagens annons enligt turordningen. */
async function createPost(chosen?: Candidate, manual = false): Promise<InstagramPost | null> {
  const pick = chosen ?? (await pickListing());
  if (!pick) return null;
  const { listing, region } = pick;
  return prisma.instagramPost.create({
    data: {
      listingId: listing.id,
      region,
      caption: captionOf(listing, region),
      images: listing.images.slice(0, MAX_PHOTOS),
      token: randomBytes(24).toString("base64url"),
      manual,
    },
  });
}

async function sendPreview(post: InstagramPost, headline: string) {
  const html = `<!doctype html>
<html lang="sv"><body style="margin:0;background:#f4f8fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px">
    <div style="background:#fff;border-radius:16px;padding:24px;box-shadow:0 1px 3px rgba(15,23,42,.08)">
      <p style="margin:0 0 4px;font-size:13px;color:#64748b">Dagens förslag till Instagram</p>
      <h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(headline)}</h1>
      <img src="${escapeHtml(post.images[0])}" alt="" width="552" style="width:100%;height:auto;border-radius:12px;display:block" />
      <p style="margin:16px 0 0;font-size:13px;color:#64748b">${post.images.length} bilder och slutbilden.</p>
      <pre style="margin:12px 0 0;padding:14px;background:#f1f5f9;border-radius:10px;white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.5">${escapeHtml(post.caption)}</pre>
      <p style="margin:20px 0 0"><a href="${escapeHtml(reviewUrl(post))}" style="display:inline-block;background:#157e6c;color:#fff;font-weight:600;padding:12px 20px;border-radius:10px;text-decoration:none">Granska och publicera</a></p>
      <p style="margin:12px 0 0;font-size:13px;color:#64748b">Gör du ingenting publiceras inlägget automatiskt i dag kl. ${AUTO_PUBLISH_HOUR}.00. På sidan kan du publicera direkt, ändra texten, välja en annan lägenhet eller stoppa dagens inlägg.</p>
    </div>
  </div>
</body></html>`;
  return sendOwnerMail(`Instagram: ${headline}`, html, `${headline}\n\n${post.caption}\n\n${reviewUrl(post)}`);
}

/**
 * Dagens förslag: väljer en annons, sparar inlägget som väntande och mailar
 * förhandsvisningen. Gamla förslag som ingen svarat på läggs undan, så att det
 * bara finns ett att ta ställning till. Körs av cron en gång om dagen.
 */
export async function proposeDailyPost(now = new Date()) {
  const fresh = new Date(now.getTime() - PENDING_HOURS * 3_600_000);
  const waiting = await prisma.instagramPost.findFirst({ where: { status: "pending", manual: false, createdAt: { gte: fresh } } });
  if (waiting) return { status: "waiting" as const, postId: waiting.id };
  // Förslag tagna för hand får ligga kvar några dagar: de är ofta tänkta att
  // publiceras utspritt, och en annons som lagts undan föreslås aldrig igen.
  const manualCutoff = new Date(now.getTime() - MANUAL_PENDING_DAYS * 24 * 3_600_000);
  await prisma.instagramPost.updateMany({
    where: { status: "pending", OR: [{ manual: false }, { createdAt: { lt: manualCutoff } }] },
    data: { status: "expired", decidedAt: now },
  });

  const post = await createPost();
  if (!post) return { status: "none" as const };
  const listing = await prisma.listing.findUnique({ where: { id: post.listingId } });
  const mail = await sendPreview(post, listing ? headlineOf(listing) : post.listingId);
  return { status: "proposed" as const, postId: post.id, listingId: post.listingId, mailed: mail.ok, mailError: mail.error };
}

/**
 * Ett förslag utöver dagens, framtaget i adminportalen: den bästa annonsen i en
 * region, eller en bestämd annons. Ingen förhandsvisning mailas – den som tar
 * fram förslaget skickas direkt till granskningssidan.
 */
export async function proposeExtra(choice: { region?: Region; listingId?: string }): Promise<InstagramPost | null> {
  let chosen: Candidate | undefined;
  if (choice.listingId) chosen = await eligibleCandidate(choice.listingId);
  else if (choice.region) chosen = (await candidates()).find((c) => c.region === choice.region);
  return chosen ? createPost(chosen, true) : null;
}

/** Annonsen som kandidat, om den får visas på Instagram enligt samma regler som urvalet. */
export async function eligibleCandidate(listingId: string): Promise<Candidate | undefined> {
  return (await candidates(new Date(), { allDoors: true })).find((c) => c.listing.id === listingId);
}

/**
 * Andra annonser att välja bland på granskningssidan: de bästa i varje region
 * först, så att valet inte bara blir fem lägenheter i samma kommun. Området som
 * redan föreslås hoppas över – där är det oftast samma nybygge med en annan dörr.
 */
export async function alternatives(current?: { kommun: string; stadsdel: string } | null, count = 5): Promise<Candidate[]> {
  const sameArea = (c: Candidate) =>
    !!current && c.listing.kommun === current.kommun && c.listing.stadsdel === current.stadsdel;
  const all = (await candidates()).filter((c) => !sameArea(c));
  const picked: Candidate[] = [];
  const regions = new Set<string>();
  const areas = new Set<string>();
  const take = (c: Candidate) => {
    picked.push(c);
    regions.add(c.region);
    areas.add(`${c.listing.kommun}|${c.listing.stadsdel}`);
  };
  // Först den bästa i varje region, sedan de bästa i övrigt – men bara en per område.
  for (const c of all) if (picked.length < count && !regions.has(c.region)) take(c);
  for (const c of all) {
    if (picked.length >= count) break;
    if (!picked.includes(c) && !areas.has(`${c.listing.kommun}|${c.listing.stadsdel}`)) take(c);
  }
  return picked;
}

/**
 * Byter förslaget mot en annan annons: den valda, eller nästa i turordningen.
 * Det gamla förslaget läggs undan för gott och föreslås inte igen.
 */
export async function proposeAnother(post: InstagramPost, listingId?: string): Promise<InstagramPost | null> {
  let chosen: Candidate | undefined;
  if (listingId) {
    chosen = (await candidates()).find((c) => c.listing.id === listingId);
    if (!chosen) return null;
  }
  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: ["pending", "failed"] } },
    data: { status: "rejected", decidedAt: new Date() },
  });
  if (count === 0) return null;
  // Ett utbytt förslag behåller sin sort: dagens förslag publiceras fortfarande
  // automatiskt i kväll, ett framtaget för hand gör det inte.
  return createPost(chosen, post.manual);
}

/** Stoppar förslaget utan att ta fram ett nytt: i dag blir det inget inlägg. */
export async function skipPost(post: InstagramPost): Promise<boolean> {
  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: ["pending", "failed"] } },
    data: { status: "rejected", decidedAt: new Date() },
  });
  return count > 0;
}

/**
 * Publicerar dagens förslag om klockan passerat `AUTO_PUBLISH_HOUR` och ingen tagit
 * ställning till det. Anropas var 30:e minut av GitHub-jobbet och en gång om
 * dagen av Vercels cron; dessförinnan görs ingenting, inte ens en
 * databasfråga. Förslag framtagna för hand publiceras aldrig av sig själva.
 */
export async function autoPublishDue(now = new Date()) {
  if (stockholmClock(now).hour < AUTO_PUBLISH_HOUR) return { status: "early" as const };
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const posts = await prisma.instagramPost.findMany({
    where: { status: "pending", manual: false, createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
  });
  const post = posts.find((p) => autoPublishesToday(p, now));
  if (!post) return { status: "nothing" as const };

  const listing = await prisma.listing.findUnique({ where: { id: post.listingId } });
  const headline = listing ? headlineOf(listing) : post.listingId;
  try {
    const done = await publishPost(post, post.caption);
    await sendOwnerNotice(`Publicerat på Instagram: ${headline}`, [
      `Dagens förslag publicerades automatiskt kl. ${AUTO_PUBLISH_HOUR}.`,
      done.permalink ?? "",
    ]);
    return { status: "published" as const, postId: post.id, permalink: done.permalink };
  } catch (err) {
    // Ett anrop till kan ha hunnit före (GitHub och Vercel samtidigt). Då är det
    // inget fel, och ingen ska larmas.
    const now2 = await prisma.instagramPost.findUnique({ where: { id: post.id }, select: { status: true } });
    if (now2?.status === "publishing" || now2?.status === "published") return { status: "busy" as const };
    const message = (err as Error).message;
    // Felet ska bara mailas en gång. Har publiceringen inte ens börjat (annonsen
    // borttagen) står förslaget kvar som väntande och hade annars prövats igen
    // varje halvtimme.
    await prisma.instagramPost.updateMany({ where: { id: post.id, status: "pending" }, data: { status: "failed", error: message.slice(0, 500) } });
    await sendOwnerNotice(`Instagram: publiceringen misslyckades`, [
      `Dagens förslag (${headline}) kunde inte publiceras automatiskt.`,
      message,
      `Försök igen eller välj en annan lägenhet: ${reviewUrl(post)}`,
    ]);
    return { status: "failed" as const, postId: post.id, error: message };
  }
}

/**
 * Publicerar förslaget, med texten som den står efter eventuella ändringar.
 * Statusen sätts till `publishing` först och bara om den var väntande, så att
 * ett dubbelklick inte ger två inlägg.
 */
export async function publishPost(post: InstagramPost, caption: string) {
  const listing = await prisma.listing.findUnique({ where: { id: post.listingId }, select: { active: true } });
  if (!listing?.active) throw new Error("Annonsen är borttagen hos förmedlingen. Välj en annan lägenhet.");

  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: ["pending", "failed"] } },
    data: { status: "publishing", caption, error: null },
  });
  if (count === 0) throw new Error("Förslaget är redan publicerat eller bortvalt.");

  try {
    const { mediaId, permalink } = await publishCarousel(slideUrls(post), caption);
    return prisma.instagramPost.update({
      where: { id: post.id },
      data: { status: "published", publishedAt: new Date(), decidedAt: new Date(), mediaId, permalink },
    });
  } catch (err) {
    const message = (err as Error).message.slice(0, 500);
    await prisma.instagramPost.update({ where: { id: post.id }, data: { status: "failed", error: message } });
    throw err;
  }
}
