/**
 * Instagrams publicerings-API, via Metas "Unified login".
 *
 * Nyckeln (`INSTAGRAM_ACCESS_TOKEN`) är en systemanvändarnyckel som aldrig går ut,
 * kopplad till appen "Hitta Lyan publicering" i företagsportföljen Hitta Lyan. Den
 * fungerar bara mot **graph.facebook.com** – graph.instagram.com svarar "Cannot
 * parse access token". Taket är 100 publiceringar per dygn.
 *
 * Ett karusellinlägg görs i tre steg: en behållare per bild, en behållare för
 * karusellen och sist publiceringen. Instagram hämtar bilderna själv från de
 * adresser vi anger, så de måste gå att nå från internet – lokalt går det inte
 * att publicera.
 */
const API = "https://graph.facebook.com/v23.0";

export function instagramConfig() {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  const userId = process.env.INSTAGRAM_USER_ID;
  return token && userId ? { token, userId } : null;
}

/** Metas felobjekt. Bara `error_user_msg` visades förut, och den säger sällan varför. */
interface GraphErrorBody {
  message?: string;
  code?: number;
  error_subcode?: number;
  error_user_title?: string;
  error_user_msg?: string;
  is_transient?: boolean;
  fbtrace_id?: string;
}

/**
 * Gör Metas fel läsbart. Användartexten ("Det gick inte att skapa objektet")
 * är densamma för många olika fel; koden, underkoden och den tekniska texten
 * säger vad som faktiskt hände, och `fbtrace_id` är vad Metas support frågar efter.
 */
export function describeGraphError(status: number, step: string, e: GraphErrorBody | undefined): string {
  const said = e?.error_user_msg ?? e?.message ?? "okänt fel";
  const details = [
    e?.error_user_title && e.error_user_title !== said ? e.error_user_title : null,
    e?.message && e.message !== said ? e.message : null,
    e?.code != null ? `kod ${e.code}${e.error_subcode != null ? `/${e.error_subcode}` : ""}` : null,
    e?.is_transient ? "tillfälligt enligt Meta" : null,
    e?.fbtrace_id ? `fbtrace ${e.fbtrace_id}` : null,
  ].filter(Boolean);
  return `Instagram svarade ${status} (${step}): ${said}${details.length ? ` [${details.join(" · ")}]` : ""}`;
}

async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string> = {}, step = path): Promise<T> {
  const config = instagramConfig();
  if (!config) throw new Error("INSTAGRAM_ACCESS_TOKEN eller INSTAGRAM_USER_ID saknas");
  const body = new URLSearchParams(params);
  const url = method === "GET" ? `${API}/${path}?${body}` : `${API}/${path}`;
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${config.token}` },
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: GraphErrorBody };
  if (!res.ok || json.error) {
    const message = describeGraphError(res.status, step, json.error);
    console.error("[instagram]", message);
    throw new Error(message);
  }
  return json;
}

/**
 * Hämtar varje bild själv innan Instagram får adresserna. Instagram hämtar dem
 * vid publiceringen, och kan den inte det svarar den bara "Det gick inte att
 * skapa objektet" – utan att säga vilken bild det gällde. Här får vi veta det.
 *
 * Bildrouten cachas på Vercels CDN, så hämtningen värmer dessutom upp bilderna:
 * Instagram får dem direkt i stället för att vänta på att varje foto renderas.
 */
async function checkImages(imageUrls: string[]): Promise<(string | null)[]> {
  return Promise.all(
    imageUrls.map(async (url, i) => {
      const which = `Bild ${i + 1} av ${imageUrls.length}`;
      try {
        const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
        const type = res.headers.get("content-type") ?? "";
        await res.arrayBuffer().catch(() => undefined);
        if (!res.ok) return `${which} svarade ${res.status}`;
        if (!type.startsWith("image/jpeg")) return `${which} är ${type || "okänd typ"}, inte JPEG`;
        return null;
      } catch (err) {
        return `${which} gick inte att hämta (${(err as Error).name === "TimeoutError" ? "tog över 15 s" : (err as Error).message})`;
      }
    }),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Väntar tills Instagram hämtat och godkänt en behållare. Första frågan väntar
 * en stund, så att de flesta behållare är klara vid första frågan: att fråga om
 * varje bild var 1,5:e sekund från start gav dussintals anrop per inlägg, och
 * appens tak för anrop är lågt så länge den står i utvecklingsläge (kod 4).
 */
async function waitUntilReady(containerId: string, deadline: number) {
  await sleep(2500);
  for (;;) {
    const { status_code, status } = await call<{ status_code?: string; status?: string }>(
      "GET",
      containerId,
      { fields: "status_code,status" },
      "statuskollen",
    );
    if (status_code === "FINISHED") return;
    if (status_code === "ERROR" || status_code === "EXPIRED") {
      throw new Error(`Instagram kunde inte ta emot bilden (${status_code}${status ? `: ${status}` : ""})`);
    }
    if (Date.now() > deadline) throw new Error("Instagram blev inte klart med bilderna i tid");
    await sleep(2000);
  }
}

/** Texten som Instagram kan ha skrivit om: radbrytningar och blanksteg jämnas ut. */
const sameText = (a: string, b: string) => {
  const norm = (t: string) => t.replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
};

export interface PublishedMedia {
  mediaId: string;
  permalink: string | null;
  publishedAt: Date;
}

/** Kontots senaste inlägg, nyast först. */
export async function recentMedia(limit = 10): Promise<(PublishedMedia & { caption: string })[]> {
  const config = instagramConfig();
  if (!config) return [];
  const { data } = await call<{ data?: { id: string; permalink?: string; timestamp: string; caption?: string }[] }>(
    "GET",
    `${config.userId}/media`,
    { fields: "id,permalink,timestamp,caption", limit: String(limit) },
    "kontots inlägg",
  );
  return (data ?? []).map((m) => ({
    mediaId: m.id,
    permalink: m.permalink ?? null,
    publishedAt: new Date(m.timestamp),
    caption: m.caption ?? "",
  }));
}

/**
 * Inlägget med den här texten, om det publicerats efter `since`. Meta kan svara
 * med fel på publiceringen trots att inlägget gick ut – 22 dec svarade den 403
 * "Application request limit reached" (kod 4/2207051) i samma sekund som
 * inlägget kom upp på kontot. Utan den här kollen stod platsen som misslyckad,
 * och "Försök igen" hade gett en dubblett.
 */
export function findPublished(media: (PublishedMedia & { caption: string })[], caption: string, since: Date): PublishedMedia | null {
  const hit = media.find((m) => m.publishedAt.getTime() >= since.getTime() - 120_000 && sameText(m.caption, caption));
  return hit ? { mediaId: hit.mediaId, permalink: hit.permalink, publishedAt: hit.publishedAt } : null;
}

/**
 * Publicerar ett karusellinlägg och returnerar inläggets id och adress.
 * `imageUrls` ska vara JPEG-bilder som går att hämta utan inloggning, 2–10 st.
 *
 * Bilder som `optional` släpper igenom får falla bort om de inte går att hämta,
 * så länge minst `minImages` finns kvar. En enda trasig bildadress hos
 * förmedlingen fällde förut hela inlägget – och en plats som misslyckats
 * publiceras inte av sig själv igen. Bortfallna bilder står i `skipped`.
 */
export async function publishCarousel(
  imageUrls: string[],
  caption: string,
  { optional = () => false, minImages = 2, budgetMs = 45_000 }: { optional?: (index: number) => boolean; minImages?: number; budgetMs?: number } = {},
) {
  const config = instagramConfig();
  if (!config) throw new Error("INSTAGRAM_ACCESS_TOKEN eller INSTAGRAM_USER_ID saknas");
  if (imageUrls.length < 2 || imageUrls.length > 10) throw new Error(`En karusell tar 2–10 bilder, inte ${imageUrls.length}`);
  const deadline = Date.now() + budgetMs;
  const problems = await checkImages(imageUrls);
  const kept = imageUrls.filter((_, i) => !problems[i]);
  const skipped = problems.filter((p): p is string => !!p);
  if (problems.some((p, i) => p && !optional(i)) || kept.length < Math.max(2, minImages)) {
    throw new Error(`Instagram hade inte kunnat hämta bilderna. ${skipped.join(" · ")}. Välj en annan lägenhet eller försök igen.`);
  }

  // Bildernas behållare görs samtidigt; ordningen bestäms av listan i karusellen.
  const children = await Promise.all(
    kept.map((image_url, i) =>
      call<{ id: string }>(
        "POST",
        `${config.userId}/media`,
        { image_url, is_carousel_item: "true" },
        `bild ${i + 1} av ${kept.length}`,
      ).then((r) => r.id),
    ),
  );
  await Promise.all(children.map((id) => waitUntilReady(id, deadline)));

  const carousel = await call<{ id: string }>(
    "POST",
    `${config.userId}/media`,
    { media_type: "CAROUSEL", children: children.join(","), caption },
    "karusellen",
  );
  await waitUntilReady(carousel.id, deadline);

  const startedAt = new Date();
  let mediaId: string;
  try {
    mediaId = (await call<{ id: string }>("POST", `${config.userId}/media_publish`, { creation_id: carousel.id }, "publiceringen")).id;
  } catch (err) {
    // Felet kan vara falskt: titta efter inlägget innan det räknas som misslyckat.
    await sleep(3000);
    const found = findPublished(await recentMedia(5).catch(() => []), caption, startedAt);
    if (!found) throw err;
    console.warn(`[instagram] publicerat trots felet: ${(err as Error).message}`);
    return { mediaId: found.mediaId, permalink: found.permalink, skipped };
  }
  // Adressen är en bonus. Inlägget är redan ute och får inte räknas som misslyckat.
  const permalink = await call<{ permalink?: string }>("GET", mediaId, { fields: "permalink" }, "adressen")
    .then((r) => r.permalink ?? null)
    .catch(() => null);
  return { mediaId, permalink, skipped };
}
