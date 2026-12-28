import sharp from "sharp";

/**
 * Bilderna i inlägget görs kvadratiska, 1080×1080 – Instagram beskär annars
 * alla bilder i en karusell efter den första, och förmedlingarnas foton har alla
 * möjliga format. Fotot läggs hela, utan beskärning, på en suddig och mörkare
 * kopia av sig själv. Ett beskuret rumsfoto tappar annars halva rummet.
 */
export const SLIDE_SIZE = 1080;

/** Instagram tar bara JPEG när bilder publiceras via API:t. */
export const SLIDE_TYPE = "image/jpeg";

/**
 * Större bild hos källan när det går. Momentum (Boplats Syd, Uppsala) lyssnar
 * på `width`; vi sparar 480 px för listan, men ett inlägg behöver mer.
 */
export function largerImage(url: string): string {
  if (url.includes("/mypages/image/")) return url.replace(/([?&])width=\d+/, `$1width=${SLIDE_SIZE}`);
  return url;
}

export const IMAGE_HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; HittaLyan/1.0; +https://www.hittalyan.se)" };

export async function fetchImage(url: string): Promise<Buffer> {
  const res = await fetch(largerImage(url), {
    headers: IMAGE_HEADERS,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Bilden svarade ${res.status}: ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Gör fotot kvadratiskt. Med `banner` läggs en färdigritad PNG i övre vänstra
 * hörnet – köns banderoll på inläggets första bild (`banners.generated.ts`).
 */
export async function renderPhoto(source: Buffer, banner?: Buffer): Promise<Buffer> {
  // rotate() utan vinkel följer EXIF, så att telefonfoton inte hamnar på sidan.
  const photo = sharp(source, { failOn: "none" }).rotate();
  const [background, foreground] = await Promise.all([
    photo.clone().resize(SLIDE_SIZE, SLIDE_SIZE, { fit: "cover" }).blur(36).modulate({ brightness: 0.55 }).toBuffer(),
    photo.clone().resize(SLIDE_SIZE, SLIDE_SIZE, { fit: "inside" }).toBuffer(),
  ]);
  return sharp(background)
    .composite([{ input: foreground, gravity: "center" }, ...(banner ? [{ input: banner, top: 0, left: 0 }] : [])])
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}
