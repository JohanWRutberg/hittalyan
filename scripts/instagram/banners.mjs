/**
 * Ritar de snedställda banderollerna i övre vänstra hörnet av första bilden i
 * varje Instagraminlägg, en per kö, med förmedlingens hela namn – på två rader
 * där det är långt ("Stockholms / Bostadsförmedling").
 *
 *   node scripts/instagram/banners.mjs
 *
 * Skriver src/lib/instagram/banners.generated.ts med bilderna som base64-PNG.
 * Text kan inte ritas på servern – Vercels funktioner har inga typsnitt – så
 * banderollerna ritas här, i sajtens typsnitt Geist, och följer med koden.
 * Kör om skriptet i stället för att redigera filen.
 */
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const font = join(dirname(require.resolve("next/package.json")), "dist/next-devtools/server/font/geist-latin.woff2");
const fontFace = `@font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${readFileSync(font).toString("base64")}) format("woff2"); }`;

// Måtten gäller den färdiga bilden, 1080×1080. Banderollen är 124 px hög, så att
// två rader får plats. Den var 92 px fram till 23 dec 2026, och kön syntes dåligt
// i flödet, där bilden visas en bra bit mindre än 1080 px. Rutan måste vara så stor att bandets ytterkant når
// bildens kanter inom den – annars klipps bandet av med ett rakt snitt mitt i
// fotot. Den undre raden ligger längre från hörnet och har därför mer plats:
// där står det längre ordet.
const BOX = 460;
const BAND = 124;
/** Banderollens mitt ligger så här långt in från hörnet, längs båda kanterna. */
const INSET = 165;

/** En rad per element. */
const LABELS = {
  stockholm: ["Stockholms", "Bostadsförmedling"],
  vast: ["Boplats Väst"],
  syd: ["Boplats Syd"],
  uppsala: ["Uppsala", "Bostadsförmedling"],
  homeq: ["HomeQ"],
};

const html = (label) => `<!doctype html><html><head><style>
${fontFace}
html, body { margin: 0; width: ${BOX}px; height: ${BOX}px; overflow: hidden; background: transparent; }
.band {
  position: absolute; left: ${INSET}px; top: ${INSET}px; width: ${BOX * 1.6}px; height: ${BAND}px;
  transform: translate(-50%, -50%) rotate(-45deg);
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: #157e6c; color: #fff; text-align: center;
  font: 700 37px/1.12 Geist, sans-serif; letter-spacing: 0.01em;
  box-shadow: 0 5px 18px rgba(0, 0, 0, 0.35);
  border-top: 3px solid rgba(255, 255, 255, 0.35); border-bottom: 3px solid rgba(255, 255, 255, 0.35);
}
</style></head><body><div class="band">${label.map((l) => `<div>${l}</div>`).join("")}</div></body></html>`;

// CHROMIUM_PATH: en annan Chromium än den Playwright själv laddat ned.
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: BOX, height: BOX }, deviceScaleFactor: 1 });
const out = {};
for (const [market, label] of Object.entries(LABELS)) {
  await page.setContent(html(label));
  await page.evaluate(() => document.fonts.ready);
  out[market] = (await page.screenshot({ type: "png", omitBackground: true })).toString("base64");
}
await browser.close();

// Bildrouten cachas ett dygn på Vercels CDN. Versionen står i första bildens
// adress, så att en ny banderoll syns direkt – även i inlägg som redan väntar.
const version = createHash("sha1").update(Object.values(out).join("")).digest("hex").slice(0, 8);
const body = Object.entries(out)
  .map(([m, b64]) => `  ${m}: "${b64}",`)
  .join("\n");
writeFileSync(
  join(root, "src/lib/instagram/banners.generated.ts"),
  `// Ritad av scripts/instagram/banners.mjs – redigera inte för hand, kör om skriptet.
// Snedställda banderoller (PNG, ${BOX}×${BOX}) för övre vänstra hörnet av första bilden.
import type { Market } from "@/lib/markets";

export const BANNER_VERSION = "${version}";

export const BANNER_PNG: Record<Market, string> = {
${body}
};
`,
);
console.log("Skrev src/lib/instagram/banners.generated.ts");
