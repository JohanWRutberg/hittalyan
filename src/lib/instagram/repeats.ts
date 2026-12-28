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
/**
 * Sista värdet i `photoKeys` när alla foton är prövade. Saknas det föll någon
 * hämtning bort, och då prövas de igen nästa gång.
 */
const COMPLETE = "klar";
/** Hämtningar åt gången. Med alla på en gång föll några bort, och likadana slapp igenom. */
const CONCURRENCY = 12;

/** Samma foto prövas ofta flera gånger i rad: vid förslag, val och publicering. */
const cache = new Map<string, string>();

/**
 * En källa som inte svarar lämnas i fred en minut efter några fel i rad. Annars
 * väntar varje foto ut sin tidsgräns, och med hundra foton hinner sidan inte klart.
 */
const FAILURES_BEFORE_PAUSE = 4;
const PAUSE_MS = 60_000;
const hosts = new Map<string, { failures: number; at: number }>();
function paused(host: string): boolean {
  const h = hosts.get(host);
  return !!h && h.failures >= FAILURES_BEFORE_PAUSE && Date.now() - h.at < PAUSE_MS;
}

let running = 0;
const waiting: (() => void)[] = [];
async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (running >= CONCURRENCY) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await work();
  } finally {
    // Platsen lämnas över till nästa i kön i stället för att släppas.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/**
 * Fingeravtryck av ett foto. "gone" om det inte finns kvar, "failed" om det inte
 * gick att läsa just nu. Innehållet jämförs och inte adressen, eftersom
 * förmedlingarna laddar upp samma foto på nytt för varje annons. Lita inte på
 * HEAD: Boplats Syd och Uppsala svarar med samma storlek för alla foton.
 */
async function photoKey(url: string): Promise<string> {
  const hit = cache.get(url);
  if (hit) return hit;
  const key = await limited(async () => {
    const first = await readKey(url);
    return first === "failed" ? readKey(url) : first;
  });
  if (key !== "failed") {
    if (cache.size > 2_000) cache.clear();
    cache.set(url, key);
  }
  return key;
}

async function readKey(url: string): Promise<string> {
  const host = URL.canParse(url) ? new URL(url).host : "";
  if (paused(host)) return "failed";
  try {
    const res = await fetch(largerImage(url), {
      headers: { ...IMAGE_HEADERS, Range: `bytes=0-${BYTES_COMPARED - 1}` },
      signal: AbortSignal.timeout(6_000),
    });
    hosts.delete(host);
    if (res.status === 404 || res.status === 410) return "gone";
    if (!res.ok || !res.body) return "failed";
    // Alla servrar bryr sig inte om Range. Då avbryter vi själva.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= BYTES_COMPARED) break;
    }
    if (size === 0) return "failed";
    return createHash("sha256").update(Buffer.concat(chunks).subarray(0, BYTES_COMPARED)).digest("base64url").slice(0, 16);
  } catch {
    hosts.set(host, { failures: (hosts.get(host)?.failures ?? 0) + 1, at: Date.now() });
    return "failed";
  }
}

async function photoKeys(images: string[]): Promise<{ keys: string[]; complete: boolean }> {
  const all = await Promise.all(images.slice(0, MAX_PHOTOS).map(photoKey));
  return { keys: [...new Set(all.filter((k) => k !== "gone" && k !== "failed"))], complete: !all.includes("failed") };
}

interface Place {
  id: string;
  kommun: string;
  stadsdel: string;
  gatuadress: string;
  lat: number | null;
  lng: number | null;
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
 * - inget foto gick att läsa: då går den varken att jämföra eller publicera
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
    select: { id: true, kommun: true, stadsdel: true, gatuadress: true, lat: true, lng: true, antalRum: true, yta: true },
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
      if (!keys.includes(COMPLETE)) {
        const read = await photoKeys(p.images);
        // Det som lästs tidigare behålls: fotot kan vara borta nu.
        const merged = [...new Set([...keys, ...read.keys])];
        // Ett inlägg som håller på att gå ut kan misslyckas och få andra foton.
        if (p.status === "published" && (read.complete || merged.length > keys.length)) {
          await prisma.instagramPost.update({
            where: { id: p.id },
            data: { photoKeys: read.complete ? [...merged, COMPLETE] : merged },
          });
        }
        keys = merged;
      }
      for (const k of keys) if (k !== COMPLETE) used.add(k);
    }),
  );
  await Promise.all(
    left.map(async (l) => {
      const { keys } = await photoKeys(l.images);
      if (keys.length === 0 || keys.some((k) => used.has(k))) out.add(l.id);
    }),
  );
  return out;
}
