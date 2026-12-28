import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { DAY_MS } from "@/lib/format";
import { MAX_PHOTOS, addressKey, areaKey } from "./select";
import { IMAGE_HEADERS, largerImage } from "./slides";

/**
 * Vad som redan lagts ut på Instagram, och därför inte får läggas ut igen.
 *
 * Annonsens id räcker inte. Förmedlingarna lägger ut ett nybygge som många
 * annonser, på flera adresser, **med samma foton**: 1,5 rok på Ellen Rydéns väg
 * och på Skogängsvägen i Bromsten har samma yta, hyra och bilder. För den som
 * följer kontot är det samma lägenhet två gånger.
 */
export const REPEAT_DAYS = 30;

/**
 * Alla foton som visas i inlägget jämförs: samma bygge har ofta samma foton i annan ordning.
 * Början av filen räcker för att skilja två foton åt, och sparar datatrafik.
 */
const BYTES_COMPARED = 64 * 1024;
/** Står i `photoKeys` när inget av ett publicerat inläggs foton gick att läsa. */
const UNREADABLE = "-";

/** Samma foto prövas ofta flera gånger i rad: vid förslag, val och publicering. */
const cache = new Map<string, string>();

/**
 * Fingeravtryck av ett foto, eller null om det inte gick att läsa. Innehållet
 * jämförs och inte adressen, eftersom förmedlingarna laddar upp samma foto på
 * nytt för varje annons. Lita inte på HEAD: Boplats Syd och Uppsala svarar med
 * samma storlek för alla foton.
 */
async function photoKey(url: string): Promise<string | null> {
  const hit = cache.get(url);
  if (hit) return hit;
  try {
    const res = await fetch(largerImage(url), {
      headers: { ...IMAGE_HEADERS, Range: `bytes=0-${BYTES_COMPARED - 1}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok || !res.body) return null;
    // Alla servrar bryr sig inte om Range. Då avbryter vi själva.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= BYTES_COMPARED) break;
    }
    if (size === 0) return null;
    const key = createHash("sha256").update(Buffer.concat(chunks).subarray(0, BYTES_COMPARED)).digest("base64url").slice(0, 16);
    if (cache.size > 2_000) cache.clear();
    cache.set(url, key);
    return key;
  } catch {
    return null;
  }
}

async function photoKeys(images: string[]): Promise<string[]> {
  const keys = await Promise.all(images.slice(0, MAX_PHOTOS).map(photoKey));
  return [...new Set(keys.filter((k): k is string => k !== null))];
}

interface Place {
  id: string;
  kommun: string;
  stadsdel: string;
  gatuadress: string;
  antalRum: number | null;
  yta: number | null;
  images: string[];
}

/** Likadan lägenhet på en annan adress: samma område, lika många rum och samma yta. */
const planKey = (l: Omit<Place, "id" | "images">) =>
  l.antalRum == null || l.yta == null ? null : `${areaKey(l)}|${l.antalRum}|${Math.round(l.yta)}`;

/**
 * Vilka av annonserna som redan lagts ut, i något annat inlägg än `except`:
 *
 * - samma annons eller samma hus, oavsett hur länge sedan
 * - en likadan lägenhet i samma område, senaste `REPEAT_DAYS` dagarna
 * - minst ett gemensamt foto bland dem som visas i inlägget, senaste `REPEAT_DAYS` dagarna
 *
 * Fotona prövas sist och bara för det som klarat resten, eftersom de måste
 * hämtas. De publicerade inläggens fingeravtryck sparas på inlägget: annonsen,
 * och fotona med den, kan försvinna hos förmedlingen inom några dagar.
 */
export async function alreadyPublished(listings: Place[], except?: string, now = new Date()): Promise<Set<string>> {
  if (listings.length === 0) return new Set();
  const posts = await prisma.instagramPost.findMany({
    where: { status: { in: ["published", "publishing"] }, ...(except ? { id: { not: except } } : {}) },
    select: { id: true, listingId: true, status: true, publishedAt: true, images: true, photoKeys: true },
  });
  const known = await prisma.listing.findMany({
    where: { id: { in: posts.map((p) => p.listingId) } },
    select: { id: true, kommun: true, stadsdel: true, gatuadress: true, antalRum: true, yta: true },
  });
  const since = now.getTime() - REPEAT_DAYS * DAY_MS;
  const recent = posts.filter((p) => p.status === "publishing" || (p.publishedAt?.getTime() ?? 0) >= since);
  const recentIds = new Set(recent.map((p) => p.listingId));
  const ids = new Set(posts.map((p) => p.listingId));
  const houses = new Set(known.map(addressKey));
  const plans = new Set(known.filter((l) => recentIds.has(l.id)).map(planKey));

  const out = new Set<string>();
  const left: Place[] = [];
  for (const l of listings) {
    const plan = planKey(l);
    if (ids.has(l.id) || houses.has(addressKey(l)) || (plan && plans.has(plan))) out.add(l.id);
    else left.push(l);
  }
  if (left.length === 0 || recent.length === 0) return out;

  const used = new Set<string>();
  await Promise.all(
    recent.map(async (p) => {
      let keys = p.photoKeys;
      if (keys.length === 0) {
        keys = await photoKeys(p.images);
        // Ett inlägg som håller på att gå ut kan misslyckas och få andra foton.
        if (p.status === "published") {
          await prisma.instagramPost.update({ where: { id: p.id }, data: { photoKeys: keys.length ? keys : [UNREADABLE] } });
        }
      }
      for (const k of keys) if (k !== UNREADABLE) used.add(k);
    }),
  );
  await Promise.all(
    left.map(async (l) => {
      if ((await photoKeys(l.images)).some((k) => used.has(k))) out.add(l.id);
    }),
  );
  return out;
}
