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

async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string> = {}): Promise<T> {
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
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; error_user_msg?: string } };
  if (!res.ok || json.error) {
    const e = json.error;
    throw new Error(`Instagram svarade ${res.status}: ${e?.error_user_msg ?? e?.message ?? "okänt fel"}`);
  }
  return json;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Väntar tills Instagram hämtat och godkänt en behållare. */
async function waitUntilReady(containerId: string, deadline: number) {
  for (;;) {
    const { status_code, status } = await call<{ status_code?: string; status?: string }>("GET", containerId, {
      fields: "status_code,status",
    });
    if (status_code === "FINISHED") return;
    if (status_code === "ERROR" || status_code === "EXPIRED") {
      throw new Error(`Instagram kunde inte ta emot bilden (${status_code}${status ? `: ${status}` : ""})`);
    }
    if (Date.now() > deadline) throw new Error("Instagram blev inte klart med bilderna i tid");
    await sleep(1500);
  }
}

/**
 * Publicerar ett karusellinlägg och returnerar inläggets id och adress.
 * `imageUrls` ska vara JPEG-bilder som går att hämta utan inloggning, 2–10 st.
 */
export async function publishCarousel(imageUrls: string[], caption: string, budgetMs = 45_000) {
  const config = instagramConfig();
  if (!config) throw new Error("INSTAGRAM_ACCESS_TOKEN eller INSTAGRAM_USER_ID saknas");
  if (imageUrls.length < 2 || imageUrls.length > 10) throw new Error(`En karusell tar 2–10 bilder, inte ${imageUrls.length}`);
  const deadline = Date.now() + budgetMs;

  // Bildernas behållare görs samtidigt; ordningen bestäms av listan i karusellen.
  const children = await Promise.all(
    imageUrls.map((image_url) =>
      call<{ id: string }>("POST", `${config.userId}/media`, { image_url, is_carousel_item: "true" }).then((r) => r.id),
    ),
  );
  await Promise.all(children.map((id) => waitUntilReady(id, deadline)));

  const carousel = await call<{ id: string }>("POST", `${config.userId}/media`, {
    media_type: "CAROUSEL",
    children: children.join(","),
    caption,
  });
  await waitUntilReady(carousel.id, deadline);

  const published = await call<{ id: string }>("POST", `${config.userId}/media_publish`, { creation_id: carousel.id });
  const { permalink } = await call<{ permalink?: string }>("GET", published.id, { fields: "permalink" });
  return { mediaId: published.id, permalink: permalink ?? null };
}
