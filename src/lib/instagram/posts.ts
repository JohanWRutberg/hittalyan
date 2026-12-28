import { randomBytes, timingSafeEqual } from "node:crypto";
import type { InstagramPost, Listing } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DAY_MS, formatKr } from "@/lib/format";
import { sendOwnerMail, sendOwnerNotice } from "@/lib/notify";
import { MARKETS, type Market } from "@/lib/markets";
import { captionOf, headlineOf } from "./caption";
import { findPublished, publishCarousel, recentMedia } from "./graph";
import { BANNER_VERSION } from "./banners.generated";
import { areaOf, type Region } from "./areas";
import { alreadyPublished } from "./repeats";
import { MAX_PHOTOS, addressKey, areaKey, candidates, ranked, spread, type Candidate } from "./select";
import {
  LATE_CREATE_MS,
  LATE_PUBLISH_MS,
  MARKET_LABEL,
  OPTIONS_PER_POST,
  PROPOSAL_HOUR,
  slotWhen,
  slotsOn,
  stockholmClock,
  type Slot,
} from "./schedule";

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

/** Förslag som tagits fram för hand får ligga kvar ett tag, men inte för evigt. */
const MANUAL_PENDING_DAYS = 3;

/** Inlägg som fortfarande går att ändra och publicera. */
const OPEN = ["pending", "failed"];

/** Sidan där förslaget granskas och publiceras. Länken i mailet går hit. */
export const reviewPath = (p: Pick<InstagramPost, "id" | "token">) =>
  `/instagram/${p.id}?t=${encodeURIComponent(p.token)}`;
export const reviewUrl = (p: Pick<InstagramPost, "id" | "token">) => `${appUrl}${reviewPath(p)}`;

/**
 * Bilderna i den ordning Instagram ska visa dem: annonsens foton, gjorda
 * kvadratiska av vår egen route, och sist slutbilden. Första fotot visas två
 * gånger – först med köns banderoll, sedan rent, så att det syns helt.
 *
 * Annonsen står i adressen (`?l=`). Bilderna cachas ett dygn, både i
 * webbläsaren och i Vercels CDN, och utan den hade ett byte av lägenhet visat
 * – och publicerat – den förra lägenhetens bilder.
 */
export function slidePaths(p: Pick<InstagramPost, "id" | "images" | "listingId">): string[] {
  const l = encodeURIComponent(p.listingId);
  // Första bilden bär köns banderoll. Dess version står i adressen, så att en
  // omritad banderoll inte döljs av CDN:ets dygnsgamla kopia.
  // Äldre inlägg kan ha sparat nio foton; med den extra bilden hade de blivit elva.
  const photos = p.images.slice(0, MAX_PHOTOS).map((_, i) => `/api/instagram/bild/${p.id}/${i}.jpg?l=${l}`);
  return [`${photos[0]}&b=${BANNER_VERSION}`, ...photos, "/instagram/slutbild.jpg"];
}
export const slideUrls = (p: Pick<InstagramPost, "id" | "images" | "listingId">) => slidePaths(p).map((s) => `${appUrl}${s}`);

/** Godkännandelänken fungerar utan inloggning, så nyckeln jämförs i konstant tid. */
export function tokenMatches(post: Pick<InstagramPost, "token">, given: string | null | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(post.token);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Det som följer med den valda lägenheten: bilder, text och region. */
function contentOf(listing: Listing, region: Region) {
  return { listingId: listing.id, region, caption: captionOf(listing, region), images: listing.images.slice(0, MAX_PHOTOS) };
}

/** Det som visas i inlägget nu, för `seen` när det byts ut. */
const shownIn = (p: InstagramPost) => [...new Set([p.listingId, ...p.options])];

async function createPost(options: Candidate[], extra: { market: Market; slotAt?: Date; manual: boolean }): Promise<InstagramPost> {
  const [first] = options;
  return prisma.instagramPost.create({
    data: {
      ...contentOf(first.listing, first.region),
      options: options.map((c) => c.listing.id),
      market: extra.market,
      slotAt: extra.slotAt ?? null,
      manual: extra.manual,
      token: randomBytes(24).toString("base64url"),
    },
  });
}

/** Unikt index som slog till: ett annat anrop hann skapa platsen först. */
const isDuplicate = (err: unknown) => (err as { code?: string }).code === "P2002";

// ---------------------------------------------------------------------------
// Dagens platser
// ---------------------------------------------------------------------------

interface Planned {
  post: InstagramPost;
  options: Candidate[];
  /** Publiceras inte av sig självt: alla alternativ ligger i områden som nyligen visats. */
  held: boolean;
}

/**
 * Skapar dagens inlägg enligt schemat (`SCHEDULE`), med fem alternativ var, och
 * mailar dem till ägaren. Görs från kl. 7 svensk tid; en plats som redan finns
 * skapas inte igen (unikt index på kö och tid), så det spelar ingen roll hur
 * många gånger cron anropar.
 *
 * Har en kö två platser samma dag (Stockholm kl. 9 och 18) delas dess bästa
 * lägenheter ut varannan, så att båda får bra alternativ. Ett område står
 * högst en gång under dagen, varken två gånger i ett inlägg eller i båda
 * (`spread()`).
 *
 * Ligger alla lägenheter som klarar reglerna i områden som nyligen visats
 * skapas platsen ändå, men **hålls** (`manual`): den publiceras bara om ägaren
 * klickar. Stockholm har ofta bara en handfull godkända områden med tillräckligt
 * många bilder, och 22 dec var alla fem publicerade senaste veckan – då blev
 * båda platserna tomma och inget mail gick ut.
 */
export async function planToday(now = new Date()) {
  if (stockholmClock(now).hour < PROPOSAL_HOUR) return { status: "early" as const };
  const slots = slotsOn(now).filter((s) => now.getTime() <= s.at.getTime() + LATE_CREATE_MS);
  if (slots.length === 0) return { status: "none" as const };

  const existing = await prisma.instagramPost.findMany({
    where: { OR: slots.map((s) => ({ market: s.market, slotAt: s.at })) },
    select: { market: true, slotAt: true },
  });
  const has = new Set(existing.map((p) => `${p.market}|${p.slotAt?.getTime()}`));
  const missing = slots.filter((s) => !has.has(`${s.market}|${s.at.getTime()}`));
  if (missing.length === 0) return { status: "planned" as const, created: 0 };

  const planned: Planned[] = [];
  const empty: Slot[] = [];
  // En kö i taget, så att nästa kös urval ser vad som redan står som alternativ.
  for (const market of MARKETS) {
    const mine = missing.filter((s) => s.market === market);
    if (mine.length === 0) continue;
    const allotted = await allot(await candidates(now, { market }), mine.length, now);
    for (const [i, slot] of mine.entries()) {
      const { options, hold } = allotted[i];
      if (options.length === 0) {
        empty.push(slot);
        continue;
      }
      try {
        planned.push({ post: await createPost(options, { market, slotAt: slot.at, manual: hold }), options, held: hold });
      } catch (err) {
        if (!isDuplicate(err)) throw err;
      }
    }
  }

  // Mailet går ut när något skapats. Blev allt tomt går det ut en gång om dagen,
  // så att ägaren vet varför – annars hade en kö utan lägenheter gett ett mail
  // varje halvtimme, eller inget alls.
  if (planned.length === 0 && (empty.length === 0 || !(await claimPlanMail(now)))) {
    return { status: "planned" as const, created: 0, empty: empty.length };
  }
  if (planned.length > 0) await claimPlanMail(now);
  const mail = await sendPlanMail(planned, empty, now);
  return {
    status: "planned" as const,
    created: planned.length,
    held: planned.filter((p) => p.held).length,
    empty: empty.length,
    posts: planned.map(({ post }) => ({ id: post.id, market: post.market, slotAt: post.slotAt })),
    mailed: mail.ok,
    mailError: mail.error,
  };
}

/**
 * Fördelar en kös kandidater på dess platser för dagen (`spread()`). Platser utan
 * fritt område får det som vilar, längst sedan visat först – men aldrig ett
 * område som redan står på en av dagens andra platser – och hålls (`hold`).
 */
async function allot(list: Candidate[], slots: number, now: Date): Promise<{ options: Candidate[]; hold: boolean }[]> {
  return withoutRepeats(list, (l) => allotOnce(l, slots), (r) => r.flatMap((s) => s.options), now);
}

/**
 * Fördelar listan och byter ut det som redan lagts ut, tills inget sådant är med.
 * Bara de som faktiskt valts prövas, inte hela listan: fotona måste hämtas.
 */
async function withoutRepeats<T>(list: Candidate[], pick: (l: Candidate[]) => T, chosen: (r: T) => Candidate[], now = new Date()): Promise<T> {
  let left = list;
  const checked = new Set<string>();
  for (;;) {
    const result = pick(left);
    const fresh = chosen(result).filter((c) => !checked.has(c.listing.id));
    const repeats = await alreadyPublished(fresh.map((c) => c.listing), undefined, now);
    if (repeats.size === 0) return result;
    for (const c of fresh) checked.add(c.listing.id);
    left = left.filter((c) => !repeats.has(c.listing.id));
  }
}

function allotOnce(list: Candidate[], slots: number): { options: Candidate[]; hold: boolean }[] {
  const free = spread(list, slots, OPTIONS_PER_POST);
  const used = new Set(free.flat());
  const holdIdx = free.flatMap((o, i) => (o.length === 0 ? [i] : []));
  const held = spread(
    list.filter((c) => !used.has(c)),
    holdIdx.length,
    OPTIONS_PER_POST,
    [...used].map((c) => areaKey(c.listing)),
    { restingFirst: true },
  );
  return free.map((options, i) => (options.length ? { options, hold: false } : { options: held[holdIdx.indexOf(i)], hold: true }));
}

/**
 * Nya alternativ för dagens platser som inte gått ut än, och ett nytt mail.
 * Knappen i adminportalen, för när reglerna ändrats under dagen och morgonens
 * förslag tagits fram med de gamla. Ersätter ägarens val och ändrade text i de
 * platserna. En plats som får ett fritt område går åter ut av sig själv; en
 * plats som inte får några alternativ alls lämnas som den är.
 */
export async function replanToday(now = new Date()) {
  const { day } = stockholmClock(now);
  const posts = (
    await prisma.instagramPost.findMany({ where: { status: "pending", slotAt: { gt: now } }, orderBy: { slotAt: "asc" } })
  ).filter((p) => p.slotAt && stockholmClock(p.slotAt).day === day);
  if (posts.length === 0) return { status: "none" as const };

  const planned: Planned[] = [];
  for (const market of MARKETS) {
    const mine = posts.filter((p) => p.market === market);
    if (mine.length === 0) continue;
    const allotted = await allot(await candidates(now, { market, ignorePostId: mine.map((p) => p.id) }), mine.length, now);
    for (const [i, post] of mine.entries()) {
      const { options, hold } = allotted[i];
      if (options.length === 0) continue;
      const [first] = options;
      const { count } = await prisma.instagramPost.updateMany({
        where: { id: post.id, status: "pending" },
        data: { ...contentOf(first.listing, first.region), options: options.map((c) => c.listing.id), manual: hold, error: null, seen: { push: shownIn(post) } },
      });
      const fresh = count > 0 ? await prisma.instagramPost.findUnique({ where: { id: post.id } }) : null;
      if (fresh) planned.push({ post: fresh, options, held: hold });
    }
  }
  if (planned.length === 0) return { status: "unchanged" as const };
  const mail = await sendPlanMail(planned, [], now, { renewed: true });
  return { status: "replanned" as const, count: planned.length, mailed: mail.ok, mailError: mail.error };
}

/** Bokför dagens morgonmail. Falskt om det redan gått ut i dag. */
async function claimPlanMail(now: Date): Promise<boolean> {
  try {
    await prisma.instagramPlanMail.create({ data: { day: stockholmClock(now).day } });
    return true;
  } catch (err) {
    if (isDuplicate(err)) return false;
    throw err;
  }
}

function optionHtml(c: Candidate, n: number, held: boolean) {
  const l = c.listing;
  const facts = [
    l.market === "homeq" ? "HomeQ" : null,
    l.gatuadress,
    l.antalRum != null ? `${l.antalRum} rum` : null,
    l.yta != null ? `${l.yta} m²` : null,
    l.hyra != null ? `${formatKr(l.hyra)}/mån` : null,
    l.balkong ? "balkong" : null,
    l.nyproduktion ? "nyproduktion" : null,
  ].filter(Boolean);
  return `<tr>
  <td style="padding:8px 0;vertical-align:top;width:96px"><img src="${escapeHtml(l.images[0])}" alt="" width="88" height="88" style="width:88px;height:88px;object-fit:cover;border-radius:8px;display:block" /></td>
  <td style="padding:8px 0 8px 12px;vertical-align:top;font-size:14px;line-height:1.45">
    <strong>${n}. ${escapeHtml(headlineOf(l))}</strong>${n === 1 && !held ? ` <span style="font-size:12px;color:#157e6c;font-weight:600">publiceras om du inte väljer</span>` : ""}<br />
    <span style="color:#64748b">${escapeHtml(facts.join(" · "))} · ${l.images.length} bilder</span>
  </td>
</tr>`;
}

async function sendPlanMail(planned: Planned[], empty: Slot[], now: Date, { renewed = false } = {}) {
  const sections = planned
    .map(({ post, options, held }) => {
      const when = post.slotAt && post.slotAt.getTime() > now.getTime() ? slotWhen(post.slotAt, now) : "strax";
      const heading = held ? `Väntar på ditt beslut – ${when}` : `Publiceras ${when}`;
      const note = held
        ? `<p style="margin:0 0 8px;font-size:13px;color:#b45309;line-height:1.45">Publiceras inte av sig självt. Alla lägenheter som klarar reglerna ligger i områden som visats de senaste dagarna, så du får avgöra. Gör du ingenting hoppas platsen över.</p>`
        : "";
      return `<div style="background:#fff;border-radius:16px;padding:24px;margin:0 0 16px;box-shadow:0 1px 3px rgba(15,23,42,.08)">
  <p style="margin:0 0 4px;font-size:13px;color:#64748b">${escapeHtml(MARKET_LABEL[post.market as Market] ?? post.market ?? "")}</p>
  <h2 style="margin:0 0 8px;font-size:18px">${escapeHtml(heading)}</h2>
  ${note}<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse">${options.map((c, i) => optionHtml(c, i + 1, held)).join("")}</table>
  <p style="margin:16px 0 0"><a href="${escapeHtml(reviewUrl(post))}" style="display:inline-block;background:#157e6c;color:#fff;font-weight:600;padding:12px 20px;border-radius:10px;text-decoration:none">Välj lägenhet och granska</a></p>
</div>`;
    })
    .join("");
  const emptyNote = empty.length
    ? `<p style="margin:0 0 16px;font-size:13px;color:#64748b">Inga lägenheter som klarar reglerna i dag: ${escapeHtml(
        empty.map((s) => `${MARKET_LABEL[s.market]} ${slotWhen(s.at, now)}`).join(", "),
      )}. De platserna hoppas över.</p>`
    : "";
  const html = `<!doctype html>
<html lang="sv"><body style="margin:0;background:#f4f8fa;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:600px;margin:0 auto;padding:32px 16px">
    <h1 style="margin:0 0 6px;font-size:20px">${renewed ? "Nya förslag till Instagram" : "Dagens förslag till Instagram"}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#64748b;line-height:1.5">${
      planned.length
        ? "Gör du ingenting publiceras alternativ 1 på sin tid, utom där det står att inlägget väntar på ditt beslut. På sidan kan du välja ett annat alternativ, slumpa fram nya, ändra texten, publicera direkt eller stoppa inlägget."
        : "I dag publiceras ingenting."
    }</p>
    ${emptyNote}${sections}
  </div>
</body></html>`;
  const emptyText = empty.length
    ? `Inga lägenheter som klarar reglerna i dag: ${empty.map((s) => `${MARKET_LABEL[s.market]} ${slotWhen(s.at, now)}`).join(", ")}.`
    : "";
  const text = [emptyText, ...planned
    .map(({ post, options, held }) =>
      [
        `${MARKET_LABEL[post.market as Market] ?? post.market} – ${post.slotAt ? slotWhen(post.slotAt, now) : ""}${held ? " (väntar på ditt beslut, publiceras inte av sig självt)" : ""}`,
        ...options.map((c, i) => `${i + 1}. ${headlineOf(c.listing)}`),
        reviewUrl(post),
      ].join("\n"),
    )]
    .filter(Boolean)
    .join("\n\n");
  const subject =
    planned.length === 0
      ? "Instagram: inga inlägg i dag"
      : planned.length === 1
      ? `Instagram: ${MARKET_LABEL[planned[0].post.market as Market] ?? ""} ${planned[0].post.slotAt ? slotWhen(planned[0].post.slotAt, now) : ""}`
      : `Instagram: ${planned.length} inlägg i dag`;
  return sendOwnerMail(`${renewed ? subject.replace("Instagram:", "Instagram, nya förslag:") : subject}`.trim(), html, text);
}

// ---------------------------------------------------------------------------
// Publicering på utsatt tid
// ---------------------------------------------------------------------------

/**
 * Publicerar det inlägg vars tid har kommit, om ingen redan publicerat eller
 * stoppat det. Ett per anrop – publiceringen tar 10–30 sekunder och funktionen
 * har 60. Två platser som råkar vara förfallna samtidigt tas i nästa anrop.
 *
 * Gamla förslag läggs undan först: en plats som inte hunnit publiceras inom
 * `LATE_PUBLISH_MS` går inte ut mitt i natten, och förslag tagna för hand får
 * ligga i `MANUAL_PENDING_DAYS` dagar. En plats vars publicering misslyckades
 * går att pröva igen i ett dygn; därefter läggs den också undan, annars hade
 * dess alternativ varit upptagna för alltid.
 */
export async function publishDue(now = new Date()) {
  const t = now.getTime();
  await prisma.instagramPost.updateMany({
    where: {
      OR: [
        { status: "pending", slotAt: { lt: new Date(t - LATE_PUBLISH_MS) } },
        { status: "failed", slotAt: { lt: new Date(t - DAY_MS) } },
        { status: { in: OPEN }, manual: true, createdAt: { lt: new Date(t - MANUAL_PENDING_DAYS * DAY_MS) } },
      ],
    },
    data: { status: "expired", decidedAt: now },
  });

  const due = await prisma.instagramPost.findFirst({
    // Hållna platser (`manual`) väntar på ägaren och går aldrig ut av sig själva.
    where: { status: "pending", manual: false, slotAt: { lte: now, gte: new Date(t - LATE_PUBLISH_MS) } },
    orderBy: { slotAt: "asc" },
  });
  if (!due) return { status: "nothing" as const };

  // Har alternativ 1 tagits bort hos förmedlingen sedan i morse tas nästa.
  const post = (await withPublishableChoice(due)) ?? due;
  const listing = await prisma.listing.findUnique({ where: { id: post.listingId } });
  const headline = listing ? headlineOf(listing) : post.listingId;
  const label = MARKET_LABEL[post.market as Market] ?? post.market;
  try {
    const done = await publishPost(post, post.caption);
    await sendOwnerNotice(`Publicerat på Instagram: ${headline}`, [
      `${label}: inlägget publicerades automatiskt ${post.slotAt ? slotWhen(post.slotAt, now) : ""}.`,
      done.permalink ?? "",
    ]);
    return { status: "published" as const, postId: post.id, permalink: done.permalink };
  } catch (err) {
    // Ett anrop till kan ha hunnit före (GitHub och Vercel samtidigt). Då är det
    // inget fel, och ingen ska larmas.
    const after = await prisma.instagramPost.findUnique({ where: { id: post.id }, select: { status: true } });
    if (after?.status === "publishing" || after?.status === "published") return { status: "busy" as const };
    const message = (err as Error).message;
    // Felet ska bara mailas en gång. Har publiceringen inte ens börjat står
    // förslaget kvar som väntande och hade annars prövats igen varje halvtimme.
    await prisma.instagramPost.updateMany({ where: { id: post.id, status: "pending" }, data: { status: "failed", error: message.slice(0, 500) } });
    await sendOwnerNotice(`Instagram: publiceringen misslyckades`, [
      `${label} (${headline}) kunde inte publiceras automatiskt.`,
      message,
      `Försök igen eller välj en annan lägenhet: ${reviewUrl(post)}`,
    ]);
    return { status: "failed" as const, postId: post.id, error: message };
  }
}

/**
 * Finns det något för `instagramTick()` att göra? Det schemalagda jobbet frågar här
 * först, så att Vercel inte väcks varje halvtimme för att svara "nej". Villkoren ska
 * täcka allt ticken gör: skapa dagens platser, publicera, stämma av misslyckade och
 * lägga undan gamla. Hellre ett anrop för mycket än ett inlägg som inte går ut.
 */
export async function instagramNeedsTick(now = new Date()): Promise<boolean> {
  const t = now.getTime();
  const open = await prisma.instagramPost.count({
    where: {
      OR: [
        { status: "failed" },
        { status: "pending", manual: false, slotAt: { lte: now } },
        { status: "pending", slotAt: { lt: new Date(t - LATE_PUBLISH_MS) } },
        { status: "pending", manual: true, createdAt: { lt: new Date(t - MANUAL_PENDING_DAYS * DAY_MS) } },
      ],
    },
  });
  if (open > 0) return true;
  if (stockholmClock(now).hour < PROPOSAL_HOUR) return false;
  const slots = slotsOn(now).filter((s) => t <= s.at.getTime() + LATE_CREATE_MS);
  if (slots.length === 0) return false;
  const created = await prisma.instagramPost.count({
    where: { OR: slots.map((s) => ({ market: s.market, slotAt: s.at })) },
  });
  return created < slots.length;
}

/** Det som cron gör varje gång: skapar dagens platser och publicerar det som är dags. */
export async function instagramTick(now = new Date()) {
  const planned = await planToday(now);
  const recovered = await recoverFailed(now).catch((err) => {
    console.error("[instagram] avstämningen misslyckades", err);
    return 0;
  });
  const published = await publishDue(now);
  return { planned, recovered, published };
}

function markPublished(id: string, media: { mediaId: string; permalink: string | null; publishedAt: Date }) {
  return prisma.instagramPost.update({
    where: { id },
    data: {
      status: "published",
      publishedAt: media.publishedAt,
      decidedAt: media.publishedAt,
      mediaId: media.mediaId,
      permalink: media.permalink,
      error: null,
    },
  });
}

/**
 * Stämmer av misslyckade inlägg från senaste dygnet mot kontot. Meta kan svara
 * med fel trots att inlägget gick ut (22 dec: 403, kod 4/2207051, och inlägget
 * låg ute samma sekund). Står platsen kvar som misslyckad räknas lägenheten inte
 * som publicerad, området vilar inte, och "Försök igen" ger en dubblett.
 * Ett anrop till Meta, och bara när det finns något att stämma av.
 */
async function recoverFailed(now: Date) {
  const failed = await prisma.instagramPost.findMany({
    where: { status: "failed", createdAt: { gte: new Date(now.getTime() - 3 * DAY_MS) } },
  });
  if (failed.length === 0) return 0;
  const media = await recentMedia(25);
  let recovered = 0;
  for (const post of failed) {
    const found = findPublished(media, post.caption, post.createdAt);
    if (!found) continue;
    await markPublished(post.id, found);
    recovered++;
    const listing = await prisma.listing.findUnique({ where: { id: post.listingId } });
    await sendOwnerNotice(`Instagram: inlägget gick ut trots felet`, [
      `${MARKET_LABEL[post.market as Market] ?? post.market} (${listing ? headlineOf(listing) : post.listingId}) publicerades, fast Meta svarade med fel. Det står nu som publicerat – försök inte igen.`,
      found.permalink ?? "",
    ]);
  }
  return recovered;
}

/**
 * Ser till att den valda lägenheten fortfarande går att publicera. Är den
 * borttagen hos förmedlingen, eller redan publicerad i ett annat inlägg, väljs
 * det första alternativet som går. Ger `null` om inget gör det.
 */
async function withPublishableChoice(post: InstagramPost): Promise<InstagramPost | null> {
  const listings = await prisma.listing.findMany({ where: { id: { in: [post.listingId, ...post.options] }, active: true } });
  const published = await alreadyPublished(listings, post.id);
  const ok = new Map(listings.filter((l) => !published.has(l.id)).map((l) => [l.id, l]));
  if (ok.has(post.listingId)) return post;
  const next = post.options.map((id) => ok.get(id)).find(Boolean);
  return next ? choose(post, next.id) : null;
}

// ---------------------------------------------------------------------------
// Ändringar från granskningssidan
// ---------------------------------------------------------------------------

/**
 * Väljer ett av inläggets alternativ. Bilder och text följer med lägenheten,
 * så en ändrad text ersätts av den nya lägenhetens.
 */
export async function choose(post: InstagramPost, listingId: string): Promise<InstagramPost | null> {
  if (!post.options.includes(listingId) && listingId !== post.listingId) return null;
  const listing = await prisma.listing.findUnique({ where: { id: listingId } });
  if (!listing?.active || (await alreadyPublished([listing], post.id)).size > 0) return null;
  const region = areaOf(listing) ?? (post.region as Region);
  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: OPEN } },
    data: { ...contentOf(listing, region), error: null },
  });
  return count > 0 ? prisma.instagramPost.findUnique({ where: { id: post.id } }) : null;
}

/**
 * Fem nya alternativ i stället för de nuvarande, och det första väljs. Urvalet
 * slumpas inom varje nivå men går fortfarande från innerstaden och utåt. De
 * nuvarande områdena kommer sist av det som ligger nära, men uteslöts de helt blev
 * varje nytt försök sämre beläget än det förra.
 */
export async function reroll(post: InstagramPost): Promise<InstagramPost | null> {
  if (!OPEN.includes(post.status)) return null;
  const market = (post.market ?? post.listingId.split(":")[0]) as Market;
  const current = await prisma.listing.findMany({
    where: { id: { in: [post.listingId, ...post.options] } },
    select: { id: true, kommun: true, gatuadress: true, stadsdel: true, lat: true, lng: true },
  });
  const skipIds = new Set(current.map((l) => l.id));
  const skipHouses = new Set(current.map(addressKey));
  const fresh = (await candidates(new Date(), { market, ignorePostId: post.id })).filter(
    (c) => !skipIds.has(c.listing.id) && !skipHouses.has(addressKey(c.listing)),
  );
  // Går inlägget inte ut av sig självt får även ett område som vilar stå först.
  const [options] = await withoutRepeats(
    ranked(fresh, { shuffle: true, demote: current.map(areaKey) }),
    (l) => spread(l, 1, OPTIONS_PER_POST, [], { restingFirst: post.manual }),
    (r) => r.flat(),
  );
  if (options.length === 0) return null;
  const [first] = options;
  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: OPEN } },
    data: { ...contentOf(first.listing, first.region), options: options.map((c) => c.listing.id), error: null, seen: { push: shownIn(post) } },
  });
  return count > 0 ? prisma.instagramPost.findUnique({ where: { id: post.id } }) : null;
}

/** Sparar en ändrad text utan att publicera. Det är den som går ut på utsatt tid. */
export async function saveCaption(post: InstagramPost, caption: string): Promise<boolean> {
  const { count } = await prisma.instagramPost.updateMany({ where: { id: post.id, status: { in: OPEN } }, data: { caption } });
  return count > 0;
}

/** Stoppar inlägget: platsen blir tom och inget publiceras automatiskt. */
export async function skipPost(post: InstagramPost): Promise<boolean> {
  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: OPEN } },
    data: { status: "rejected", decidedAt: new Date() },
  });
  return count > 0;
}

// ---------------------------------------------------------------------------
// Förslag för hand
// ---------------------------------------------------------------------------

/**
 * Ett förslag utöver schemat, framtaget i adminportalen: fem alternativ i en
 * kö, eller en bestämd annons från annonssidan. Det publiceras bara när någon
 * klickar Publicera, och inget mail skickas – den som tar fram förslaget
 * skickas direkt till granskningssidan.
 */
export async function proposeManual(choice: { market?: Market; listingId?: string }): Promise<InstagramPost | null> {
  if (choice.listingId) {
    const chosen = await eligibleCandidate(choice.listingId);
    return chosen ? createPost([chosen], { market: chosen.listing.market as Market, manual: true }) : null;
  }
  if (!choice.market) return null;
  const [options] = await withoutRepeats(
    await candidates(new Date(), { market: choice.market }),
    (l) => spread(l, 1, OPTIONS_PER_POST, [], { restingFirst: true }),
    (r) => r.flat(),
  );
  return options.length ? createPost(options, { market: choice.market, manual: true }) : null;
}

/**
 * Annonsen som kandidat, om den får visas på Instagram enligt samma regler som
 * urvalet. Att den står som alternativ i ett annat inlägg hindrar inte.
 */
export async function eligibleCandidate(listingId: string): Promise<Candidate | undefined> {
  const market = listingId.split(":")[0] as Market;
  const list = await candidates(new Date(), { market: MARKETS.includes(market) ? market : undefined, allDoors: true, includeOpen: true });
  return list.find((c) => c.listing.id === listingId);
}

// ---------------------------------------------------------------------------
// Publicering
// ---------------------------------------------------------------------------

const ALREADY_PUBLISHED = "Den här lägenheten, eller en likadan med samma hus eller foton, är redan publicerad på Instagram. Välj en annan.";

/**
 * Publicerar inlägget, med texten som den står efter eventuella ändringar.
 * Statusen sätts till `publishing` först och bara om den var väntande, så att
 * ett dubbelklick inte ger två inlägg. En annons, eller ett hus, publiceras aldrig
 * två gånger.
 */
export async function publishPost(post: InstagramPost, caption: string) {
  const listing = await prisma.listing.findUnique({ where: { id: post.listingId } });
  if (!listing?.active) throw new Error("Annonsen är borttagen hos förmedlingen. Välj en annan lägenhet.");
  if ((await alreadyPublished([listing], post.id)).size > 0) throw new Error(ALREADY_PUBLISHED);

  // En plats som misslyckats kan ändå ha gått ut (Meta svarar ibland fel trots
  // att inlägget publicerats). Då ska "Försök igen" inte ge en dubblett.
  if (post.status === "failed") {
    const found = findPublished(await recentMedia(), post.caption, post.createdAt);
    if (found) return markPublished(post.id, found);
  }

  const { count } = await prisma.instagramPost.updateMany({
    where: { id: post.id, status: { in: OPEN } },
    data: { status: "publishing", caption, error: null },
  });
  if (count === 0) throw new Error("Förslaget är redan publicerat eller bortvalt.");

  // Ett annat inlägg med samma lägenhet kan ha börjat publiceras mellan kollen
  // ovan och nu. Hellre att båda backar än att den läggs ut dubbelt.
  if ((await alreadyPublished([listing], post.id)).size > 0) {
    await prisma.instagramPost.update({ where: { id: post.id }, data: { status: post.status } });
    throw new Error(ALREADY_PUBLISHED);
  }

  try {
    // Första fotot bär köns banderoll och slutbilden står sist – de måste med.
    // Övriga foton får falla bort om förmedlingens adress är trasig, så länge
    // inlägget har minst tre foton kvar (färre om annonsen har färre). Det rena
    // första fotot räknas inte: det är samma bild som banderollens.
    const urls = slideUrls(post);
    const { mediaId, permalink, skipped } = await publishCarousel(urls, caption, {
      optional: (i) => i > 0 && i < urls.length - 1,
      minImages: Math.min(3, post.images.length) + 2,
    });
    if (skipped.length) console.warn(`[instagram] ${post.id} publicerat utan: ${skipped.join(" · ")}`);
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
