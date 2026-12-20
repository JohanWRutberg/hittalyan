/**
 * Ritar de snedställda banderollerna i övre vänstra hörnet av första bilden i
 * varje Instagraminlägg, en per kö (Stockholm, Bo Väst, Bo Syd, Uppsala, HomeQ).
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
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const font = join(dirname(require.resolve("next/package.json")), "dist/next-devtools/server/font/geist-latin.woff2");
const fontFace = `@font-face { font-family: Geist; font-weight: 100 900; src: url(data:font/woff2;base64,${readFileSync(font).toString("base64")}) format("woff2"); }`;

// Måtten gäller den färdiga bilden, 1080×1080. Hörnet är 300 px i fyrkant och
// banderollen 66 px hög, alltså ungefär en sextondel av bilden.
const BOX = 300;
const BAND = 66;
/** Banderollens mitt ligger så här långt in från hörnet, längs båda kanterna. */
const INSET = 108;

const LABELS = {
  stockholm: "Stockholm",
  vast: "Bo Väst",
  syd: "Bo Syd",
  uppsala: "Uppsala",
  homeq: "HomeQ",
};

const html = (label) => `<!doctype html><html><head><style>
${fontFace}
html, body { margin: 0; width: ${BOX}px; height: ${BOX}px; overflow: hidden; background: transparent; }
.band {
  position: absolute; left: ${INSET}px; top: ${INSET}px; width: ${BOX * 1.6}px; height: ${BAND}px;
  transform: translate(-50%, -50%) rotate(-45deg);
  display: flex; align-items: center; justify-content: center;
  background: #157e6c; color: #fff;
  font: 700 31px/1 Geist, sans-serif; letter-spacing: 0.02em;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
  border-top: 2px solid rgba(255, 255, 255, 0.35); border-bottom: 2px solid rgba(255, 255, 255, 0.35);
}
</style></head><body><div class="band">${label}</div></body></html>`;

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

const body = Object.entries(out)
  .map(([m, b64]) => `  ${m}: "${b64}",`)
  .join("\n");
writeFileSync(
  join(root, "src/lib/instagram/banners.generated.ts"),
  `// Ritad av scripts/instagram/banners.mjs – redigera inte för hand, kör om skriptet.
// Snedställda banderoller (PNG, ${BOX}×${BOX}) för övre vänstra hörnet av första bilden.
import type { Market } from "@/lib/markets";

export const BANNER_PNG: Record<Market, string> = {
${body}
};
`,
);
console.log("Skrev src/lib/instagram/banners.generated.ts");
